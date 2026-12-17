import type { CityAdapter } from "../types";
import { vancouver } from "./vancouver";
import { toronto } from "./toronto";
import { calgary } from "./calgary";
import { edmonton } from "./edmonton";
import { montreal } from "./montreal";

export const ADAPTERS: Record<string, CityAdapter> = { vancouver, toronto, calgary, edmonton, montreal };
