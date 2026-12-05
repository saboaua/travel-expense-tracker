/** Countries offered for the online holiday list. Aruba is worked out in the app, the rest come from a public holiday list. */
export const COUNTRIES: { code: string; name: string }[] = [
  { code: "AW", name: "Aruba" }, { code: "CW", name: "Curaçao" }, { code: "SX", name: "Sint Maarten" }, { code: "NL", name: "Netherlands" },
  { code: "US", name: "United States" }, { code: "CA", name: "Canada" }, { code: "MX", name: "Mexico" }, { code: "CO", name: "Colombia" },
  { code: "VE", name: "Venezuela" }, { code: "PA", name: "Panama" }, { code: "DO", name: "Dominican Republic" }, { code: "JM", name: "Jamaica" },
  { code: "BS", name: "Bahamas" }, { code: "BB", name: "Barbados" }, { code: "TT", name: "Trinidad and Tobago" }, { code: "SR", name: "Suriname" },
  { code: "BR", name: "Brazil" }, { code: "AR", name: "Argentina" }, { code: "CL", name: "Chile" }, { code: "PE", name: "Peru" },
  { code: "GB", name: "United Kingdom" }, { code: "IE", name: "Ireland" }, { code: "DE", name: "Germany" }, { code: "FR", name: "France" },
  { code: "ES", name: "Spain" }, { code: "PT", name: "Portugal" }, { code: "IT", name: "Italy" }, { code: "BE", name: "Belgium" },
  { code: "CH", name: "Switzerland" }, { code: "SE", name: "Sweden" }, { code: "NO", name: "Norway" }, { code: "DK", name: "Denmark" },
  { code: "PL", name: "Poland" }, { code: "GR", name: "Greece" }, { code: "TR", name: "Türkiye" }, { code: "ZA", name: "South Africa" },
  { code: "IN", name: "India" }, { code: "PH", name: "Philippines" }, { code: "AU", name: "Australia" }, { code: "NZ", name: "New Zealand" },
];
export const countryName = (code: string) => COUNTRIES.find((c) => c.code === code)?.name ?? code;
export const isCountry = (code: unknown): code is string => typeof code === "string" && COUNTRIES.some((c) => c.code === code);
