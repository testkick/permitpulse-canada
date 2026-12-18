// Metro regions, for grouping cities in the filter. Cities not listed fall under "Other".
export const REGIONS: Record<string, string[]> = {
  "Metro Vancouver": ["Vancouver", "Surrey", "Burnaby", "Richmond", "Coquitlam", "Delta", "New Westminster", "North Vancouver", "Langley"],
  "Greater Toronto Area": ["Toronto", "Mississauga", "Brampton", "Vaughan", "Markham", "Oakville", "Richmond Hill", "Burlington", "Oshawa", "Ajax", "Pickering", "Whitby"],
  "Calgary": ["Calgary"],
  "Edmonton": ["Edmonton"],
  "Montreal": ["Montreal"],
};

export function regionOf(city: string): string {
  for (const [r, cs] of Object.entries(REGIONS)) if (cs.includes(city)) return r;
  return "Other";
}

/** A city filter value is either a city name or "region:<name>". */
export function citiesForFilter(value: string): string[] {
  if (!value.startsWith("region:")) return [value];
  return REGIONS[value.slice(7)] ?? [];
}

/** Group [{city,n}] by region, in REGIONS order. Single-city regions stay flat. */
export function groupCities(cities: { city: string; n: number }[]) {
  const order = [...Object.keys(REGIONS), "Other"];
  const groups = new Map<string, { city: string; n: number }[]>();
  for (const c of cities) {
    const r = regionOf(c.city);
    groups.set(r, [...(groups.get(r) ?? []), c]);
  }
  return order.filter((r) => groups.has(r)).map((region) => {
    const main = REGIONS[region]?.[0];
    const list = groups.get(region)!.sort((a, b) => Number(b.city === main) - Number(a.city === main) || b.n - a.n);
    return { region, cities: list, n: list.reduce((s, c) => s + c.n, 0) };
  });
}
