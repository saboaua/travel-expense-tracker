"use client";

import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { Button, BUTTON_SIZES, BUTTON_VARIANTS } from "@/components/ui/button";
import { ToggleChip } from "@/components/ui/chip";
import { Tabs } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Alert, ALERT_VARIANTS } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

function Block({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <div><h2 className="text-lg font-bold">{title}</h2><p className="text-sm text-muted-foreground">{note}</p></div>
      <Card className="space-y-4 p-4">{children}</Card>
    </section>
  );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="space-y-1.5"><p className="text-xs font-medium text-muted-foreground">{label}</p><div className="flex flex-wrap items-center gap-2">{children}</div></div>
);

/** Every shared control in one place, to review a change on a phone and a desktop. The lists come from the components themselves. */
export default function StyleGuidePage() {
  const [chips, setChips] = useState<string[]>(["Active"]);
  const [view, setView] = useState("one");
  const [seg, setSeg] = useState("month");
  const [on, setOn] = useState(true);
  return (
    <div className={`${PAGE_WIDTH.wide} space-y-8 p-4 pb-24 md:p-8`}>
      <BackLink href="/admin/settings">Global Settings</BackLink>
      <PageHeader title="Style guide" description="Every shared button and control, with its states. Change a look in its component file and it changes everywhere." />

      <Block title="Buttons" note="One Button, in src/components/ui/button.tsx. Each variant is shown normal, disabled and with an icon.">
        {BUTTON_VARIANTS.map((v) => (
          <Row key={v} label={v}>
            <Button variant={v} data-testid={`ui-variant-${v}`}>Save</Button>
            <Button variant={v} disabled>Disabled</Button>
            <Button variant={v}><Plus className="h-4 w-4" aria-hidden="true" />With icon</Button>
          </Row>
        ))}
      </Block>

      <Block title="Button sizes" note="Taps stay 44px tall on a phone. Use xl for the main action at the bottom of a form or sheet.">
        {BUTTON_SIZES.map((s) => (
          <Row key={s} label={s}>
            {s === "icon" ? <Button size="icon" variant="ghost" aria-label="Close" data-testid="ui-size-icon"><X className="h-5 w-5" aria-hidden="true" /></Button> : <Button size={s} data-testid={`ui-size-${s}`}>Continue</Button>}
          </Row>
        ))}
        <Row label="block: full width of the row"><Button block>Save changes</Button></Row>
        <Row label="Delete next to a safe choice">
          <Button variant="outline" className="flex-1">Keep it</Button>
          <Button variant="destructive" className="flex-1"><Trash2 className="h-4 w-4" aria-hidden="true" />Remove</Button>
        </Row>
      </Block>

      <Block title="Chips" note="ToggleChip: tap to filter, sort or pick a category. Several can be on at once.">
        <Row label="ToggleChip">
          {["Active", "Paused", "Ended", "Unpaid"].map((c) => <ToggleChip key={c} on={chips.includes(c)} onClick={() => setChips((all) => (all.includes(c) ? all.filter((x) => x !== c) : [...all, c]))}>{c}</ToggleChip>)}
          <ToggleChip on={false} disabled>Disabled</ToggleChip>
        </Row>
      </Block>

      <Block title="Tabs and segmented controls" note="Tabs: switch between views or filter a list. With semantics group it is a segmented control for one choice in a form.">
        <Row label="Tabs, large (switches views)"><Tabs label="View" size="lg" value={view} onChange={setView} options={[{ id: "one", label: "Business" }, { id: "two", label: "Personal" }]} /></Row>
        <Row label="Tabs, medium with counts"><Tabs label="Filter" value={view} onChange={setView} options={[{ id: "one", label: "All", count: 12 }, { id: "two", label: "Needs attention", count: 3 }]} /></Row>
        <Row label="Segmented, full width (a choice in a form)"><div className="w-full"><Tabs label="Group by" semantics="group" fullWidth value={seg} onChange={setSeg} options={[{ id: "month", label: "Month" }, { id: "year", label: "Year" }, { id: "all", label: "All", disabled: true }]} /></div></Row>
      </Block>

      <Block title="Other controls" note="Switch, text field and alerts.">
        <Row label="Switch"><Switch checked={on} onChange={setOn} label="Example switch" /><span className="text-sm">{on ? "On" : "Off"}</span></Row>
        <Row label="Input"><Input placeholder="Type here" className="max-w-xs" /><Input placeholder="Disabled" disabled className="max-w-xs" /></Row>
        <Row label="Alert"><div className="w-full space-y-2">{ALERT_VARIANTS.map((v) => <Alert key={v} variant={v}>{v[0].toUpperCase() + v.slice(1)}: a short message that says what happened and what to do.</Alert>)}</div></Row>
      </Block>
    </div>
  );
}
