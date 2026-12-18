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
import { richmondhill } from "./richmondhill";
import { newwest } from "./newwest";
import { burlington } from "./burlington";
import { ajax } from "./ajax";
import { torontoDev } from "./toronto_dev";
import { calgaryLoc, calgaryDp } from "./calgary_plan";
import { edmontonDp } from "./edmonton_dp";
import { mississaugaSp, mississaugaOz } from "./mississauga_sp";

export const ADAPTERS: Record<string, CityAdapter> = { vancouver, toronto, calgary, edmonton, montreal, surrey, mississauga, brampton, burnaby, vaughan, richmondhill, newwest, burlington, ajax,
  // planning / development applications for cities we already cover with building permits
  toronto_dev: torontoDev, calgary_loc: calgaryLoc, calgary_dp: calgaryDp, edmonton_dp: edmontonDp, mississauga_sp: mississaugaSp, mississauga_oz: mississaugaOz };
