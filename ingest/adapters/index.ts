import type { CityAdapter } from "../types";
import { vancouver } from "./vancouver";
import { toronto } from "./toronto";
import { calgary } from "./calgary";
import { edmonton } from "./edmonton";
import { montreal } from "./montreal";
import { surrey } from "./surrey";
import { mississauga } from "./mississauga";
import { brampton } from "./brampton";
import { burnaby } from "./burnaby";
import { vaughan } from "./vaughan";

export const ADAPTERS: Record<string, CityAdapter> = { vancouver, toronto, calgary, edmonton, montreal, surrey, mississauga, brampton, burnaby, vaughan };
