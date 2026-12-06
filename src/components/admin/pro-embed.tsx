"use client";

import { createContext, useContext } from "react";

/** True inside a popup on the Plans tab: the old full pages show there without their own header or outer padding. */
export const ProEmbed = createContext(false);
export const useProEmbed = () => useContext(ProEmbed);

/** Wraps a full Pro page so it fits inside a popup. */
export function Embedded({ children }: { children: React.ReactNode }) {
  return <ProEmbed.Provider value><div className="[&>div]:!p-0" data-testid="pro-embedded">{children}</div></ProEmbed.Provider>;
}
