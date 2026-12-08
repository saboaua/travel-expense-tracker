import Link from "next/link";
import { redirect } from "next/navigation";
import { Briefcase, CheckSquare, ChevronRight, Crown, FolderKanban, Lock, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/supabase/session";
import { BusinessHeader, BusinessTabs } from "@/components/layout/BusinessTabs";
import { Button, buttonVariants } from "@/components/ui/button";
import { HeaderChip, SetupCard, StatusChip } from "@/components/ui/setup-card";
import { IconTile } from "@/components/ui/icon-tile";
import { Money } from "@/components/ui/money";
import { Alert } from "@/components/ui/alert";
import { loadLimits, whoIs } from "@/lib/limits-server";
import { projectsStatus } from "@/lib/limits";
import { PROJECT_COLS, activeCount, projectTotals, type BizProject } from "@/lib/business-projects";
import { cn, todayISO } from "@/lib/utils";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

export const metadata = { title: "Projects" };

type Rec = { project_id: string; amount: number | string; currency: string | null; amount_usd: number | string | null; category: string | null };

function Row({ p, rec, first }: { p: BizProject; rec: Rec[]; first: boolean }) {
  const t = projectTotals(rec, p.budget != null ? Number(p.budget) : null);
  return (
    <Link href={`/projects/${p.id}`} data-testid="project-row" className={`block px-4 py-3 hover:bg-accent/40 ${first ? "" : "border-t"}`}>
      <div className="flex items-center gap-3">
        <IconTile tone="projects" className="h-[34px] w-[34px] !rounded-[10px]"><Briefcase className="h-[17px] w-[17px]" /></IconTile>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-bold">{p.name}</p>
          <p className="truncate text-[13px] text-muted-foreground">{[p.client_name, `${t.count} receipt${t.count === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="text-right">
          <Money amount={t.total} currency="USD" className="text-[15px]" over={t.budgetLeft != null && t.budgetLeft < 0} />
          {p.status === "done" && <StatusChip className="mt-0.5 px-2 py-0 text-[11px]">Done</StatusChip>}
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </div>
      {t.pct != null && p.status === "active" && (
        <div className="mt-2 pl-[46px]">
          <div className="h-1.5 rounded-full bg-muted"><div className={`h-1.5 rounded-full ${t.pct >= 100 ? "bg-red-500" : t.pct >= 80 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, t.pct)}%` }} /></div>
          <p className="mt-1 text-xs text-muted-foreground">{t.pct}% of {Number(p.budget).toLocaleString("en-US")} budget</p>
        </div>
      )}
    </Link>
  );
}

export default async function ProjectsPage() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { data, error } = await supabase.from("business_projects").select(PROJECT_COLS).eq("user_id", user.id).order("created_at", { ascending: false });
  const missing = !!error;
  const projects = (data ?? []) as unknown as BizProject[];
  const { data: rows } = projects.length ? await supabase.from("business_project_receipts").select("project_id, amount, currency, amount_usd, category").eq("user_id", user.id).limit(20000) : { data: [] };
  const byProject = new Map<string, Rec[]>();
  for (const r of (rows ?? []) as Rec[]) byProject.set(r.project_id, [...(byProject.get(r.project_id) ?? []), r]);

  const [limits, who] = await Promise.all([loadLimits(supabase), whoIs(supabase, user.id)]);
  const cap = projectsStatus(limits, who, activeCount(projects), todayISO());
  const active = projects.filter((p) => p.status === "active"), done = projects.filter((p) => p.status === "done");

  return (
    <div className={`${PAGE_WIDTH.wide} space-y-4 p-4 pb-28 md:p-8`}>
      <BusinessHeader
        title="Projects"
        description="Keep each client's receipts together and report on them"
        icon={FolderKanban}
        tone="projects"
        chips={cap.limit != null && !missing ? <span data-testid="project-meter"><StatusChip soft>{cap.count} of {cap.limit} {who.pro ? "" : "free "}active projects</StatusChip></span> : undefined}
        actions={cap.full ? undefined : <Link href="/projects/new"><Button className="w-full gap-2 sm:w-auto" data-testid="new-project"><Plus className="h-4 w-4" />New project</Button></Link>}
      />
      <BusinessTabs title="Projects" description="Keep business projects and their expenses together." />

      {missing && <Alert>Business projects are not set up yet. Run supabase/migration_projects.sql in the Supabase SQL Editor.</Alert>}

      {cap.full && (
        <SetupCard icon={Lock} title={`You have ${cap.count} active projects`} help={who.pro ? `Your Pro plan includes ${cap.limit}.` : `Free includes ${cap.limit}.`} data-testid="project-limit" className="mx-auto">
          <p className="text-sm text-muted-foreground">{who.pro ? `Finish one to start another, or get the Business plan for more.` : `Finish one or get the Business plan for more.`}</p>
          {!who.business && <Link href="/plans" className={cn(buttonVariants({ size: "xl" }), "w-full gap-2 font-bold")} data-testid="project-get-pro"><Crown className="h-5 w-5" aria-hidden="true" />See the Business plan</Link>}
        </SetupCard>
      )}

      {!missing && projects.length === 0 ? (
        <SetupCard icon={Briefcase} title="No projects yet" help="Add a client, scan receipts into the project, then send a report of what you spent.">
          <Link href="/projects/new" className="block"><Button className="w-full sm:w-auto"><Plus className="mr-2 h-4 w-4" />Create your first project</Button></Link>
        </SetupCard>
      ) : (
        <div className="space-y-4">
          {active.length > 0 && (
            <SetupCard icon={Briefcase} title="Active projects" help="Receipts can still be added" end={<HeaderChip>{active.length} project{active.length === 1 ? "" : "s"}</HeaderChip>} bodyClassName="space-y-0 p-0">
              {active.map((p, i) => <Row key={p.id} p={p} rec={byProject.get(p.id) ?? []} first={i === 0} />)}
            </SetupCard>
          )}
          {done.length > 0 && (
            <SetupCard icon={CheckSquare} title="Finished" help="Projects that are done" end={<HeaderChip>{done.length} project{done.length === 1 ? "" : "s"}</HeaderChip>} bodyClassName="space-y-0 p-0">
              {done.map((p, i) => <Row key={p.id} p={p} rec={byProject.get(p.id) ?? []} first={i === 0} />)}
            </SetupCard>
          )}
        </div>
      )}
    </div>
  );
}
