/** The places you can play in. Page colours live in globals.css under [data-room]; these light the 3D keys. */
export type Room = {
  id: "starlight" | "walnut" | "emerald" | "daylight";
  name: string;
  /** Colour of the light in and around the keys. */
  light: string;
  key: string;
  case: string;
  felt: string;
  wood?: boolean;
  gloss: number;
  lamp: string;
  lampPower: number;
  fill: number;
  exposure: number;
  shadow: number;
  /** How strongly light shows between the keys, on the floor, and inside a lit key. */
  ambience: number;
  halo: number;
  keyGlow: number;
  bar: string;
};

export const ROOMS: Room[] = [
  {
    id: "starlight", name: "Starlight", light: "#ffb36b", key: "#f7f5f2", case: "#10141c", felt: "#4a1719", gloss: 0.16,
    lamp: "#fff5e8", lampPower: 2.3, fill: 0.42, exposure: 0.9, shadow: 0.5, ambience: 1, halo: 0.42, keyGlow: 0.3, bar: "#080c14",
  },
  {
    id: "walnut", name: "Walnut", light: "#ff9d42", key: "#f6f2ea", case: "#6b3f22", felt: "#5c1d1a", wood: true, gloss: 0.3,
    lamp: "#ffeedb", lampPower: 2.3, fill: 0.4, exposure: 0.86, shadow: 0.5, ambience: 1, halo: 0.36, keyGlow: 0.25, bar: "#1c110a",
  },
  {
    id: "emerald", name: "Emerald", light: "#7df0c0", key: "#f1f1ea", case: "#0a2f27", felt: "#0f3a30", gloss: 0.18,
    lamp: "#fffaf0", lampPower: 2.1, fill: 0.44, exposure: 0.86, shadow: 0.5, ambience: 0.85, halo: 0.26, keyGlow: 0.2, bar: "#04201a",
  },
  {
    id: "daylight", name: "Daylight", light: "#ff5a1f", key: "#f6f6f3", case: "#ff5a1f", felt: "#2b3230", gloss: 0.42,
    lamp: "#fff6ea", lampPower: 2.6, fill: 0.55, exposure: 0.82, shadow: 0.26, ambience: 0.5, halo: 0, keyGlow: 0.12, bar: "#cfd5d2",
  },
];
