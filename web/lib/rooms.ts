/** The places you can play in. Page colours live in globals.css under [data-room]; these light the 3D keys. */
export type Room = {
  id: "starlight" | "walnut" | "emerald" | "daylight";
  name: string;
  /** Colour of the light in and around the keys. */
  light: string;
  key: string;
  case: string;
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
    id: "starlight", name: "Starlight", light: "#ffb36b", key: "#f5eee3", case: "#10141c", gloss: 0.16,
    lamp: "#fff0dc", lampPower: 2.3, fill: 0.42, exposure: 0.9, shadow: 0.5, ambience: 1, halo: 0.42, keyGlow: 0.3, bar: "#080c14",
  },
  {
    id: "walnut", name: "Walnut", light: "#ff9d42", key: "#f3ebdc", case: "#6b3f22", wood: true, gloss: 0.3,
    lamp: "#ffeedb", lampPower: 2.3, fill: 0.4, exposure: 0.86, shadow: 0.5, ambience: 1, halo: 0.36, keyGlow: 0.25, bar: "#1c110a",
  },
  {
    id: "emerald", name: "Emerald", light: "#7df0c0", key: "#eceadf", case: "#0a2f27", gloss: 0.18,
    lamp: "#fffaf0", lampPower: 2.1, fill: 0.44, exposure: 0.86, shadow: 0.5, ambience: 0.85, halo: 0.26, keyGlow: 0.2, bar: "#04201a",
  },
  {
    id: "daylight", name: "Daylight", light: "#ff5a1f", key: "#f4f3ee", case: "#ff5a1f", gloss: 0.42,
    lamp: "#fff6ea", lampPower: 2.6, fill: 0.55, exposure: 0.82, shadow: 0.26, ambience: 0.5, halo: 0, keyGlow: 0.12, bar: "#cfd5d2",
  },
];
