import { PageShell } from "@/components/layout/PageShell";
import { FlightLine } from "@/components/flights/FlightLine";
import { Money } from "@/components/ui/money";
import { flightLine, nextFlight, type TripFlight } from "@/lib/flights";
import { FeaturedTripCard } from "@/components/dashboard/FeaturedTripCard";
import { TripWeather } from "@/components/TripWeather";
import { SharedTrips } from "@/components/sharing/SharedTrips";
import { tripBadge } from "@/lib/trip-card";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plane, ChevronRight, Camera } from "lucide-react";
import { formatDate, formatDateRange, todayISO, daysBetween } from "@/lib/utils";
import { DashboardHeader } from "@/components/DashboardHeader";
import { buildScanOptions } from "@/lib/scan-destination";
import { getDestinationInfo } from "@/lib/destination";
import { WeatherCard } from "@/components/WeatherCard";
import { AdvisoryTile } from "@/components/AdvisoryTile";
import { PassportBalloon } from "@/components/documents/PassportBalloon";
import { currentPassport, docScope, documentStatus, kindLabel, maskNumber, numberLabel, renewalAlert, showsOn, sortForTiles, tileCountdown } from "@/lib/documents";
import { DocumentTiles, type DocTile } from "@/components/documents/DocumentTiles";
import { buildAccessNotification, buildNotifications, buildSecurityNotifications } from "@/lib/notifications";
import { buildSharingNotifications, type SharingOverview } from "@/lib/sharing";
import { permissionsFromRoles, type RoleRecord } from "@/lib/access";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/session";
import { TripPlaces } from "@/components/TripPlaces";
import { PersonalTiles } from "@/components/PersonalTiles";
import { HolidayCard } from "@/components/holidays/HolidayCard";
import { LeaveCards } from "@/components/leave/LeaveCards";
import { summarizePersonal } from "@/lib/personal/summary";
import { fetchLinkedSpends, withLinkedTotals } from "@/lib/offline-personal";
import { DashboardViews } from "@/components/DashboardViews";
import { WelcomeTourLoader } from "@/components/welcome/WelcomeTourLoader";
import { GettingStarted } from "@/components/welcome/GettingStarted";
import { cleanTracks, shouldShowWelcome } from "@/lib/welcome";
import { buildRows, type DashboardProject, type DashboardRow } from "@/lib/personal/dashboard";
import { hotelOf } from "@/lib/hotel";
import { PAPER_COLS, latestPapers, type TripPaper } from "@/lib/trip-papers";
import { cardChecklist } from "@/lib/trip-checklist";
import { onlySpending } from "@/lib/personal/price-notes";
import { fetchDashboardItems } from "@/lib/personal/dashboard-items";
import { fetchTripTotals } from "@/lib/trip-totals";
import { FLIGHT_COLS, DOCUMENT_TILE_COLS, DOCUMENT_TILE_COLS_BASE, DOCUMENT_TILE_COLS_NUMBER, PROFILE_HOME_COLS, PROFILE_HOME_PLACE_COLS, PROFILE_HOME_WELCOME_COLS, PERSONAL_PROJECT_COLS, withColumnFallback, withColumnFallback3 } from "@/lib/columns";

export default async function DashboardPage({ searchParams }: { searchParams?: Promise<{ tour?: string }> }) {
  const forcedTour = (await searchParams)?.tour === "1";
  const supabase = await createClient();
  const user = await getCurrentUser();
  // Failsafe: the middleware already sends signed-out visitors away; if one ever got here, never run a query without an owner
  if (!user) redirect("/login");
  const uid = user?.id;

  // Wave 1: everything that only needs to know who is signed in, asked together
  const [profileRes, tripsRes, docRes, flagRes, rolesRes, flightsRes, papersRes, checklistRes] = await Promise.all([
    withColumnFallback3(
      (cols) => supabase.from("profiles").select(cols).eq("id", uid).single(),
      PROFILE_HOME_WELCOME_COLS,
      PROFILE_HOME_PLACE_COLS,
      PROFILE_HOME_COLS
    ),
    withColumnFallback(
      (cols) => supabase.from("trips").select(cols).eq("user_id", uid).order("start_date", { ascending: true }),
      "id, name, destination, start_date, end_date, status, hotel_name, hotel_address",
      "id, name, destination, start_date, end_date, status",
    ),
    // Passport renewal reminder (works before the documents migration is run: the query just returns nothing)
    withColumnFallback3(
      (cols) => supabase.from("travel_documents").select(cols).eq("user_id", uid),
      DOCUMENT_TILE_COLS,
      DOCUMENT_TILE_COLS_NUMBER,
      DOCUMENT_TILE_COLS_BASE
    ),
    supabase.from("app_settings").select("personal_enabled").eq("id", 1).single(),
    supabase.from("roles").select("key, label, permissions, known_features"),
    // Flights on the trips (a database without the flights table just gives none)
    supabase.from("trip_flights").select(FLIGHT_COLS).eq("user_id", uid),
    // Trip papers (a database without the table just gives none)
    supabase.from("trip_papers").select(PAPER_COLS).eq("user_id", uid),
    // The private trip checklist (a database without the table just gives none, and the card is not shown)
    supabase.from("trip_checklist_items").select("id, trip_id, title, done, sort, created_at").eq("user_id", uid).limit(5000),
  ]);
  const flightsByTrip = new Map<string, TripFlight[]>();
  for (const f of (flightsRes.data ?? []) as unknown as TripFlight[]) flightsByTrip.set(f.trip_id, [...(flightsByTrip.get(f.trip_id) ?? []), f]);
  const papersByTrip = new Map<string, TripPaper[]>();
  for (const p of (papersRes.error ? [] : (papersRes.data ?? [])) as unknown as TripPaper[]) papersByTrip.set(p.trip_id, [...(papersByTrip.get(p.trip_id) ?? []), p]);
  const lineFor = (tripId: string) => flightLine(flightsByTrip.get(tripId) ?? [], Date.now());
  const profile = profileRes.data as unknown as { first_name: string | null; last_name: string | null; full_name: string | null; avatar_url: string | null; role: string | null; home_country?: string | null; home_city?: string | null; welcome_seen_at?: string | null; welcome_tracks?: string[] | null } | null;
  type TripRow = { id: string; name: string; destination: string | null; start_date: string; end_date: string | null; status: string; hotel_name?: string | null; hotel_address?: string | null };
  const trips = tripsRes.data as unknown as TripRow[] | null;
  type DocRow = { id: string; kind: string; title: string; issuing_country: string | null; expiry_date: string | null; trip_id: string | null; file_path: string | null; created_at: string; document_number?: string | null; show_on?: string | null };
  const docRows = (docRes.data || []) as unknown as DocRow[];
  const role = (profile?.role as string) || "user";
  const roleRows = rolesRes.error ? null : ((rolesRes.data || []) as RoleRecord[]);
  const myPerms = permissionsFromRoles(role, roleRows);
  const personalAllowed = !(flagRes.data && flagRes.data.personal_enabled === false);

  const passportAlert = renewalAlert(currentPassport(docRows.filter((d) => d.kind === "passport")), trips || [], todayISO());
  const docCounts: Record<string, number> = {};
  for (const d of docRows) if (d.trip_id) docCounts[d.trip_id] = (docCounts[d.trip_id] || 0) + 1;

  // Which trip the hero shows (decides which destination photo to look up)
  const todayStr = todayISO();
  const endOfTrip = (t: { start_date: string; end_date: string | null }) => t.end_date || t.start_date;
  const openTrips = (trips || []).filter((t) => t.status === "active");
  const featuredTrip =
    openTrips.filter((t) => t.start_date <= todayStr && endOfTrip(t) >= todayStr).sort((x, y) => x.start_date.localeCompare(y.start_date))[0] ||
    openTrips.filter((t) => t.start_date > todayStr).sort((x, y) => x.start_date.localeCompare(y.start_date))[0] ||
    openTrips.filter((t) => endOfTrip(t) < todayStr).sort((x, y) => y.start_date.localeCompare(x.start_date))[0] ||
    null;

  // Wave 2: what depends on the role, the personal switch or the hero trip, all asked together
  const wantsSecurity = myPerms.has("security.view");
  const wantsSummary = myPerms.has("personal") && personalAllowed;
  const wantsDash = myPerms.has("personal.dashboard") && personalAllowed;
  const wantsSharing = myPerms.has("sharing");
  const monthStart = `${todayISO().slice(0, 7)}-01`;
  const [eventsRes, groceryRes, summaryProjectsRes, scanProjectsRes, dashEx, dashGr, dashGi, dashPj, dashCu, destinationInfo, sharingRes, tripTotals] = await Promise.all([
    // Security alerts are only for admins (the same people who can open Admin > Security)
    wantsSecurity
      ? supabase
          .from("security_events")
          .select("event_type, severity, created_at")
          .in("severity", ["warning", "critical"])
          .gte("created_at", new Date(Date.now() - 24 * 3_600_000).toISOString())
          .order("created_at", { ascending: false })
          .limit(300)
      : null,
    // Personal tiles: only when the section is on and the role has it (tables may not exist before the personal migration)
    wantsSummary ? withColumnFallback((cols) => supabase.from("grocery_receipts").select(cols).eq("user_id", uid).gte("purchase_date", monthStart), "total, currency, prices_only", "total, currency").then((r) => onlySpending<{ total: number; currency: string }>(r)) : null,
    wantsSummary ? supabase.from("personal_projects").select("id, kind, status, personal_expenses(amount_usd)").eq("user_id", uid).eq("status", "active") : null,
    // Active projects and personal trips: places a scanned receipt can go
    wantsSummary ? supabase.from("personal_projects").select(PERSONAL_PROJECT_COLS).eq("user_id", uid).eq("status", "active").order("created_at", { ascending: false }) : null,
    // Personal dashboard (analytics): the person's own personal expenses and grocery receipts, read under row-level security.
    wantsDash ? supabase.from("personal_expenses").select("project_id, merchant, amount, currency, amount_usd, category, expense_date").eq("user_id", uid).order("expense_date", { ascending: false }).limit(5000) : null,
    wantsDash ? withColumnFallback((cols) => supabase.from("grocery_receipts").select(cols).eq("user_id", uid).order("purchase_date", { ascending: false }).limit(5000), "id, store, purchase_date, total, currency, prices_only", "id, store, purchase_date, total, currency").then((r) => onlySpending<{ id: string; store: string; purchase_date: string; total: number; currency: string }>(r)) : null,
    // The lines of those receipts, so the dashboard can show where grocery money goes by category
    wantsDash ? fetchDashboardItems(supabase, uid) : null,
    wantsDash ? supabase.from("personal_projects").select("id, name, kind, status, destination, start_date, end_date").eq("user_id", uid) : null,
    wantsDash ? supabase.from("currencies").select("code, usd_rate") : null,
    featuredTrip ? getDestinationInfo(featuredTrip.destination) : null,
    // Partner sharing: invites waiting for an answer show on the bell (only for roles that have the option)
    wantsSharing ? supabase.rpc("sharing_overview") : null,
    // What each trip has spent: added up in the database, not by downloading every expense
    fetchTripTotals(supabase, (trips ?? []).map((t) => t.id)),
  ]);

  const securityNotifications = eventsRes ? buildSecurityNotifications(eventsRes.data || [], Date.now()) : [];
  // Admin only: new app options nobody has reviewed yet
  const accessNotifications = role === "admin" ? buildAccessNotification(roleRows || []) : [];
  const sharingNotifications = sharingRes && !sharingRes.error ? buildSharingNotifications(sharingRes.data as SharingOverview) : [];
  const notifications = [
    ...securityNotifications,
    ...sharingNotifications,
    ...accessNotifications,
    ...buildNotifications({ passportAlert, trips: trips || [], docCounts, today: todayISO() }),
  ].sort((a, b) => ({ urgent: 0, warning: 1, info: 2 })[a.severity] - ({ urgent: 0, warning: 1, info: 2 })[b.severity]);

  let personalSummary: ReturnType<typeof summarizePersonal> | null = null;
  if (groceryRes && summaryProjectsRes && !groceryRes.error && !summaryProjectsRes.error) {
    // Quick spends attached to a project count in that project's total too
    const linked = await fetchLinkedSpends(supabase);
    personalSummary = summarizePersonal(groceryRes.data, withLinkedTotals((summaryProjectsRes.data ?? []) as { id?: string; personal_expenses?: { amount_usd: number | string | null }[] | null }[], linked) as never);
  }

  let scanProjects: { id: string; kind: string; name: string; destination: string | null; start_date: string | null; end_date: string | null; status: string | null }[] = [];
  const personalOn = wantsSummary;
  if (scanProjectsRes && !scanProjectsRes.error) scanProjects = (scanProjectsRes.data || []) as typeof scanProjects;

  let dashRows: DashboardRow[] | null = null;
  let dashProjects: DashboardProject[] = [];
  if (dashEx && dashGr && dashPj && !dashEx.error && !dashGr.error && !dashPj.error) {
    const rates: Record<string, number> = {};
    for (const c of dashCu?.data || []) if (c.usd_rate && Number(c.usd_rate) > 0) rates[String(c.code).toUpperCase()] = Number(c.usd_rate);
    dashRows = buildRows(dashEx.data, dashGr.data, rates, dashGi && !dashGi.error ? dashGi.data : null);
    dashProjects = (dashPj.data || []) as DashboardProject[];
  }

  const today = todayISO();
  const endOf = (t: { start_date: string; end_date: string | null }) => t.end_date || t.start_date;
  const byStart = (x: { start_date: string }, y: { start_date: string }) => x.start_date.localeCompare(y.start_date);

  const activeAll = (trips || []).filter((t) => t.status === "active");
  const activeCount = activeAll.length;

  // Order: in progress now, then upcoming (soonest first), then trips that ended but are still open.
  const ongoing = activeAll.filter((t) => t.start_date <= today && endOf(t) >= today).sort(byStart);
  const upcoming = activeAll.filter((t) => t.start_date > today).sort(byStart);
  const ended = activeAll.filter((t) => endOf(t) < today).sort((x, y) => byStart(y, x));
  const activeTripsList = [...ongoing, ...upcoming, ...ended];

  // Featured = in progress, else the soonest upcoming, else the latest trip that has passed
  // but is still active (receipts can keep coming in until it is marked completed)
  const featured = ongoing[0] || upcoming[0] || ended[0] || null;

  const otherTrips = activeTripsList.filter((t) => t.id !== featured?.id);

  const isPassed = (t: { start_date: string; end_date: string | null }) => endOf(t) < today;

  // Greeting identity: profile first name, else first word of the full name, else the email prefix
  const firstName =
    profile?.first_name || (profile?.full_name ? String(profile.full_name).split(" ")[0] : null) || user?.email?.split("@")[0] || null;
  const initials = (
    profile?.first_name && profile?.last_name
      ? `${profile.first_name[0]}${profile.last_name[0]}`
      : profile?.full_name
        ? String(profile.full_name).split(" ").filter(Boolean).slice(0, 2).map((w: string) => w[0]).join("")
        : (firstName || "?").slice(0, 2)
  ).toUpperCase();

  // Scan / Upload targets. Trips: in progress, then still-open past trips (receipts keep arriving), then upcoming
  const scanOptions = buildScanOptions({
    trips: [...ongoing, ...ended, ...upcoming].map((t) => ({ id: t.id, name: t.name, destination: t.destination, start_date: t.start_date, end_date: t.end_date, range: formatDateRange(t.start_date, t.end_date) })),
    projects: scanProjects,
    canTrips: myPerms.has("trips"),
    canPersonal: personalOn,
    canDocuments: myPerms.has("documents"),
    shopping: true,
  });

  // Tiles for the person's own documents (not tied to a trip), soonest to expire first. "Show on" decides which dashboard lists each one.
  const toTile = (d: DocRow): DocTile => {
    const st = documentStatus(d.kind, d.expiry_date, todayISO());
    return {
      id: d.id,
      kind: d.kind,
      kindLabel: kindLabel(d.kind),
      title: d.title,
      country: d.issuing_country,
      number: d.document_number ? maskNumber(d.document_number) : null,
      expiry: d.expiry_date,
      level: st.level,
      statusLabel: st.label,
      filePath: d.file_path,
      numberLabel: numberLabel(d.kind),
      countdown: tileCountdown(d.kind, d.expiry_date, todayISO()),
      scope: docScope(d),
    };
  };
  const ownDocs = sortForTiles(docRows.filter((d) => !d.trip_id));
  const accountDocs = ownDocs.filter((d) => showsOn(d, "business"));
  const docTiles: DocTile[] = accountDocs.slice(0, 4).map(toTile);
  const personalDocsAll = ownDocs.filter((d) => showsOn(d, "personal"));
  const personalDocTiles: DocTile[] = personalDocsAll.slice(0, 6).map(toTile);

  const businessView = (
    <>
      {/* The bell lists everything; only an expired or nearly-expired passport also gets a banner */}
      {passportAlert && passportAlert.level !== "renew" && <PassportBalloon alert={passportAlert} />}

      <HolidayCard />

      {/* Vacation & sick leave: one card for each business you belong to (only for roles that have it) */}
      <LeaveCards />

      {/* Active Trips */}
      <Card className="max-md:border-0 max-md:bg-transparent max-md:shadow-none">
        <CardHeader className="flex flex-row items-center justify-between gap-3 max-md:px-0">
          <div className="min-w-0 space-y-1">
            <CardTitle>Active Trips</CardTitle>
            <CardDescription>Your ongoing and upcoming travels. Completed trips are in Trips.</CardDescription>
          </div>
          <Link href="/trips">
            <Button variant="outline" size="sm">See all</Button>
          </Link>
        </CardHeader>
        <CardContent className="space-y-4 max-md:px-0 max-md:pb-0">
          {activeTripsList.length === 0 ? (
            <Card data-testid="no-active-trips">
              <CardContent className="py-12 text-center">
                <Plane className="mx-auto mb-3 h-10 w-10 text-muted-foreground" aria-hidden="true" />
                <p className="text-muted-foreground">No active trips.</p>
              </CardContent>
            </Card>
          ) : (
            <>
              {featured && (() => {
                const fTotal = tripTotals.get(featured.id)?.total ?? 0;
                const fFlights = flightsByTrip.get(featured.id) ?? [];
                const fNext = nextFlight(fFlights, Date.now());
                return (
                  <>
                  <FeaturedTripCard
                    trip={featured}
                    imageUrl={destinationInfo?.imageUrl ?? null}
                    badge={tripBadge(featured.start_date, featured.end_date, today)!}
                    flight={fNext}
                    flights={fFlights}
                    serverNow={Date.now()}
                    hotel={hotelOf(featured as { hotel_name?: string | null; hotel_address?: string | null })}
                    checklist={checklistRes.error ? null : cardChecklist(featured, trips ?? [], (checklistRes.data ?? []) as unknown as Parameters<typeof cardChecklist>[2])}
                    papers={papersRes.error ? null : { count: (papersByTrip.get(featured.id) ?? []).length, latest: latestPapers(papersByTrip.get(featured.id) ?? []) }}
                    total={fTotal}
                    count={tripTotals.get(featured.id)?.count ?? 0}
                  />
                  <TripWeather destination={featured.destination} start={featured.start_date} end={featured.end_date} today={today} editHref={`/trips/${featured.id}/edit`} />
                  </>
                );
              })()}

              {otherTrips.length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Also coming up</p>
                  {otherTrips.map((trip) => {
                    const tripTotal = tripTotals.get(trip.id)?.total ?? 0;
                    const sub = trip.start_date > today ? `in ${daysBetween(today, trip.start_date)} days` : isPassed(trip) ? "Passed" : "In progress";
                    return (
                      <div key={trip.id} className="flex items-stretch gap-2">
                      <Link
                        href={`/trips/${trip.id}`}
                        className="flex min-h-16 min-w-0 flex-1 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-2.5 transition-colors hover:bg-accent"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{trip.name}</p>
                          <p className="text-sm text-muted-foreground">
                            {formatDate(trip.start_date)}
                            {trip.end_date && ` \u2013 ${formatDate(trip.end_date)}`} &middot; {sub}
                          </p>
                          {lineFor(trip.id) && <div className="mt-0.5"><FlightLine flight={lineFor(trip.id)!} /></div>}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-semibold tabular-nums"><Money amount={tripTotal} currency="USD" /></span>
                          <ChevronRight className="h-4 w-4 text-muted-foreground" />
                        </div>
                      </Link>
                      {sub === "In progress" && (
                        <Link href={`/trips/${trip.id}/add-expense`} data-testid="also-add-expense" aria-label={`Add expense to ${trip.name}`} className="flex min-h-16 w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
                          <Camera className="h-4 w-4" aria-hidden="true" />Add
                        </Link>
                      )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Trips partners shared with me: photo, dates and flights, no amounts */}
      <SharedTrips kind="trip" />

      {/* Dutch travel advice for the trip the hero shows (needs a destination) */}
      {featured?.destination && <AdvisoryTile tripId={featured.id} destination={featured.destination} />}

      {/* Top 10 things to do and places to eat for the trip that is on now or next; hidden with no trip or destination */}
      {myPerms.has("trips") && <TripPlaces today={today} trips={activeTripsList.map((t) => ({ id: t.id, name: t.name, destination: t.destination, start: t.start_date, end: t.end_date }))} />}

      {/* Documents: one tile per saved document, soonest to expire first */}
      {myPerms.has("documents") && <DocumentTiles tiles={docTiles} total={accountDocs.length} />}

      {/* Without the Personal dashboard option the tiles stay here, so nobody loses the links */}
      {!dashRows && personalSummary && <PersonalTiles summary={personalSummary} />}
    </>
  );

  return (
    <PageShell size="wide">
      {shouldShowWelcome(profile?.welcome_seen_at, forcedTour) && (
        <WelcomeTourLoader userId={uid} forced={forcedTour} home={{ country: profile?.home_country ?? "", city: profile?.home_city ?? "" }} tracks={cleanTracks(profile?.welcome_tracks)} />
      )}
      <DashboardHeader
        firstName={firstName}
        initials={initials}
        avatarUrl={profile?.avatar_url || null}
        activeCount={activeCount}
        scanOptions={scanOptions}
        home={profile?.home_country || profile?.home_city ? { country: profile?.home_country, city: profile?.home_city } : null}
        notifications={notifications}
        canUseTrips={myPerms.has("trips")}
        weather={<WeatherCard inline />}
        hasPersonalView={!!dashRows}
      />

      {/* After the tour: the steps that are left. People who were here before the tour existed have no picks, so no card. */}
      {Array.isArray(profile?.welcome_tracks) && !forcedTour && (
        <GettingStarted userId={uid} homeSet={!!(profile?.home_country || profile?.home_city)} tracksSet={profile.welcome_tracks.length > 0} />
      )}

      {dashRows ? (
        <DashboardViews
          rows={dashRows}
          projects={dashProjects}
          today={today}
          docs={personalDocTiles}
          docTotal={personalDocsAll.length}
          canDocuments={myPerms.has("documents")}
        >
          {businessView}
        </DashboardViews>
      ) : (
        businessView
      )}
    </PageShell>
  );
}
