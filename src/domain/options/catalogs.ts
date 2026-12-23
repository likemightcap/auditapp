import { choice, type Schema } from "../audit/schema.ts";
import { safetyCategories } from "../audit/safetyCatalog.ts";

export interface Option<Code extends string = string> {
  readonly code: Code;
  readonly label: string;
  readonly source: "master_specification" | "pdf" | "application";
  readonly legacyAlias?: string;
}

function catalog<const T extends Record<string, string>>(
  labels: T,
  source: Option["source"] = "master_specification",
): readonly Option<Extract<keyof T, string>>[] {
  return Object.freeze(Object.entries(labels).map(([code, label]) =>
    Object.freeze({ code: code as Extract<keyof T, string>, label, source })));
}

export function catalogSchema<const C extends readonly Option[]>(options: C): Schema<C[number]["code"]> {
  if (options.length === 0) throw new Error("An option catalog cannot be empty");
  const codes = options.map(({ code }) => code);
  return choice([codes[0], ...codes.slice(1)]);
}

export const programs = catalog({
  pseg: "PSE&G", njng: "NJNG", ace: "ACE", sjg: "SJG", jcpl: "JCP&L",
  other: "Other", private: "None / Private",
});
export const electricUtilities = catalog({
  ace: "Atlantic City Electric (ACE)",
  lavallette: "Borough of Lavallette Electric",
  milltown: "Borough Of Milltown Electric",
  park_ridge: "Borough Of Park Ridge Electric Department",
  south_river: "Borough Of South River Electric Utility",
  butler: "Butler Power and Light",
  jcpl: "Jersey Central Power & Light (JCP&L)",
  madison: "Madison Water and Electric Department",
  pemberton: "Pemberton Borough Lighting",
  pseg: "PSE&G",
  rockland: "Rockland Electric",
  seaside_heights: "Seaside Heights Electric Utility",
  sussex: "Sussex Rural Electric Cooperative",
  vineland: "Vineland Municipal Electric Utility",
  other: "Other / Exact",
}, "application");
export const gasUtilities = catalog({
  etg: "Elizabethtown Gas (ETG)",
  njng: "New Jersey Natural Gas (NJNG)",
  pseg: "PSE&G",
  sjg: "South Jersey Gas (SJG)",
  heating_oil: "Heating Oil Company",
  propane: "Propane Supplier",
  other: "Other / Exact",
}, "application");

export function utilityProviderSchema<const Code extends string>(options: readonly Option<Code>[]) {
  const accepted: readonly Option<Code | typeof programs[number]["code"]>[] = [
    ...options, ...programs.filter(old => !options.some(option => option.code === old.code)),
  ];
  return catalogSchema(accepted);
}
// Placeholder until administrators can create and manage audit templates.
export const jobTemplates = catalog({ standard_audit: "Standard Audit" }, "application");
// Snugg Pro calls this field the job stage.
export const jobStages = catalog({
  lead: "Lead", audit: "Audit", retrofit: "Retrofit", test_out: "Test-Out", qa: "QA", complete: "Complete",
});
export const jobStatuses = catalog({
  draft: "Draft", in_progress: "In Progress", field_complete: "Field Complete",
  review_required: "Review Required", complete: "Complete", submitted: "Submitted",
}, "application");
export const billAvailability = catalog({ yes: "Yes", no: "No", partial: "Partial" });
export const retrievalMethods = catalog({
  homeowner: "Homeowner Provided", utility_portal: "Utility Portal", office: "Contractor / Office",
  hoa: "HOA / Property Manager", servicetitan_attachment: "ServiceTitan Attachment",
  other: "Other", not_retrieved: "Not Retrieved",
});
export const concerns = catalog({
  high_bills: "High Energy Bills", drafts: "Drafts", cold_rooms: "Cold Rooms", hot_rooms: "Hot Rooms",
  uneven_temperatures: "Uneven Temperatures", high_humidity: "High Humidity", low_humidity: "Low Humidity",
  moisture: "Moisture / Water Intrusion", air_quality: "Indoor Air Quality", odors: "Odors",
  hvac_noise: "HVAC Noise", hvac_reliability: "HVAC Reliability", ice_dams: "Ice Dams",
  attic_comfort: "Attic Comfort", basement_comfort: "Basement Comfort",
  crawlspace: "Crawlspace Issues", openings: "Windows / Doors", other: "Other",
});
export const homeTypes = catalog({
  detached: "Single Family Detached", attached: "Single Family Attached", duplex: "Duplex",
  townhouse: "Townhouse", two_to_four_units: "2-4 Unit Building",
  manufactured_single: "Single-Wide Manufactured Home", manufactured_double: "Double-Wide Manufactured Home",
  other: "Other",
});
// Choices under Single Family Attached; Single Family Detached and Unknown need no further detail.
export const attachedTypes = catalog({
  duplex: "Duplex", townhouse: "Townhouse / Townhome", two_to_four_units: "2-4 Unit Building", other: "Other",
});
export const orientations = catalog({ n: "N", ne: "NE", e: "E", se: "SE", s: "S", sw: "SW", w: "W", nw: "NW" });
export const foundationTypes = catalog({
  basement: "Basement", crawlspace: "Crawlspace", slab: "Slab", frame_floor: "Frame Floor / Manufactured",
  other: "Other",
});
export const locations = catalog({
  conditioned: "Conditioned Space", basement: "Basement", crawlspace: "Crawlspace", attic: "Attic",
  garage: "Garage", utility_room: "Utility Room", mechanical_room: "Mechanical Room",
  closet: "Closet", living_space: "Living Space", exterior: "Exterior", other: "Other",
});
export const assemblyLocations = catalog({
  main: "Main", front: "Front", rear: "Rear", left: "Left", right: "Right",
  addition: "Addition", garage: "Garage", other: "Other",
});
export const fuels = catalog({
  natural_gas: "Natural Gas", propane: "Propane / LPG", fuel_oil: "Fuel Oil",
  electricity: "Electricity", wood: "Wood", pellets: "Pellets", other: "Other", none: "None / N/A",
});
export const insulationTypes = Object.freeze([
  { code: "none", label: "None", legacyAlias: "N", source: "pdf" },
  { code: "fiberglass_batt", label: "Fiberglass Batt", legacyAlias: "FG", source: "pdf" },
  { code: "blown_fiberglass", label: "Blown Fiberglass", legacyAlias: "BFG", source: "pdf" },
  { code: "rigid_foam", label: "Rigid Foam Board", legacyAlias: "RF", source: "pdf" },
  { code: "cellulose", label: "Cellulose", legacyAlias: "CE", source: "pdf" },
  { code: "spray_foam", label: "Spray Polyurethane Foam", legacyAlias: "SPF", source: "pdf" },
  { code: "mineral_wool", label: "Rock / Mineral Wool", legacyAlias: "R", source: "pdf" },
  { code: "other", label: "Other", source: "master_specification" },
] as const satisfies readonly Option[]);
export const ceilingTypes = catalog({
  flat: "Flat Ceiling", sloped: "Sloped Ceiling", vaulted: "Vaulted Ceiling",
  knee_wall: "Knee Wall", roof_deck: "Roof Deck", other: "Other",
});
export const entranceTypes = catalog({
  pull_down: "Pull-Down Stairs", hatch: "Hatch", knee_wall_door: "Knee-Wall Door",
  full_door: "Full-Size Door", scuttle: "Scuttle", other: "Other",
});
export const wallConstruction = catalog({
  two_by_three: "2x3", two_by_four: "2x4", two_by_six: "2x6", two_by_eight: "2x8",
  masonry: "Brick / Masonry", concrete: "Concrete", other: "Other",
});
export const framingSizes = catalog({
  two_by_four: "2x4", two_by_six: "2x6", two_by_eight: "2x8", two_by_ten: "2x10",
  two_by_twelve: "2x12", other: "Other",
});
// How the cavity is framed. Optional context for the 3D assemblies; it does not change any calculation.
export const framingTypes = catalog({
  joist: "Joists", rafter: "Rafters", truss: "Trusses", stud: "Studs", other: "Other",
}, "application");
export const sidingTypes = catalog({
  vinyl: "Vinyl", aluminum: "Aluminum", wood: "Wood", fiber_cement: "Fiber Cement",
  stucco: "Stucco", brick: "Brick", stone: "Stone", masonry: "Masonry", other: "Other",
});
export const glazingTypes = catalog({
  single: "Single Pane", single_storm: "Single Pane + Storm", double: "Double Pane",
  double_low_e: "Double Pane Low-E", triple: "Triple Pane", other: "Other",
});
export const frameTypes = catalog({
  vinyl: "Vinyl", wood: "Wood", clad: "Wood / Metal Clad", metal: "Aluminum / Metal",
  fiberglass: "Fiberglass", composite: "Composite", other: "Other",
});
export const doorTypes = catalog({
  wood: "Wood", insulated_steel: "Insulated Steel", fiberglass: "Fiberglass",
  glass: "Glass / Patio Door", other: "Other",
});
export const conditioning = catalog({
  conditioned: "Conditioned", intentionally_heated: "Intentionally Heated",
  intentionally_cooled: "Intentionally Cooled", heated_cooled: "Heated and Cooled",
  incidental: "Incidentally Conditioned", unconditioned: "Unconditioned",
});
export const crawlConditions = catalog({
  unvented_unconditioned: "Unvented / Unconditioned", vented_year_round: "Vented Year Round",
  vented_summer: "Vented Summer Only", conditioned: "Conditioned",
});
export const basementConditioningModes = catalog({
  intentional: "Intentional", continuous_circulation: "Intentional with Continuous Circulation",
  incidental_desired: "Incidental — Desired (e.g., Leaky Ducts)",
  none_or_undesired: "None or Undesired Incidental",
}, "application");
export const crawlInsulationConfigurations = catalog({
  exterior_wall: "Insulation on Exterior Crawlspace Walls",
  living_floor: "Insulation Under Only the Living-Space Floor",
  uninsulated: "Crawlspace Is Uninsulated",
}, "application");
export const equipmentCategories = catalog({
  heating_cooling: "Heating + Cooling", heating_only: "Heating Only", cooling_only: "Cooling Only",
});
export const equipmentTypes = catalog({
  furnace_ac: "Furnace + Central AC", furnace_heat_pump: "Furnace + Heat Pump",
  central_heat_pump: "Central Heat Pump", ductless_heat_pump: "Ductless Heat Pump",
  packaged_heat_pump: "Packaged Heat Pump", packaged_furnace_ac: "Packaged Furnace / AC",
  geothermal: "Geothermal Heat Pump", furnace: "Furnace", boiler: "Boiler",
  resistance: "Electric Resistance / Baseboard", space_heater: "Direct Heater / Space Heater",
  hydronic: "Hydronic System", wood_stove: "Wood Stove", pellet_stove: "Pellet Stove",
  central_ac: "Central AC", ductless_ac: "Ductless Mini-Split AC", room_ac: "Window / Room AC",
  packaged_ac: "Packaged AC", evaporative: "Evaporative Cooler", other: "Other",
  electric_furnace: "Electric Furnace", wall_heater: "Wall / Floor Heater",
  fireplace: "Fireplace / Supplemental Heat", through_wall_ac: "Through-Wall AC",
  portable_ac: "Portable AC",
});
export const ventingTypes = catalog({
  atmospheric: "Atmospheric", induced_draft: "Induced Draft", power_vented: "Power Vented",
  sealed_combustion: "Sealed Combustion", direct_vent: "Direct Vent", pvc_direct: "PVC Direct Vent",
});
export const flowDirections = catalog({ upflow: "Upflow", downflow: "Downflow", horizontal: "Horizontal" });
export const waterHeaterTypes = catalog({
  tank: "Tank - Standard", tankless: "Tankless / On-Demand", heat_pump: "Heat Pump Water Heater",
  indirect: "Sidearm / Indirect", combi: "Combination / Combi", other: "Other",
  boiler_coil: "Boiler Tankless Coil", solar_assisted: "Solar-Assisted",
});
export const distributionTypes = catalog({
  ducted: "Ducted Forced Air", hydronic_baseboard: "Hydronic Baseboard",
  hydronic_radiators: "Hydronic Radiators", steam: "Steam Radiators",
  radiant_floor: "Radiant Floor", ductless: "Ductless",
  electric_baseboard: "Electric Baseboard / Direct", other: "Other",
}, "application");
export const ductMaterials = catalog({
  sheet_metal: "Sheet Metal", flex: "Flexible Duct", duct_board: "Duct Board",
  mixed: "Mixed", other: "Other",
}, "application");
export const equipmentConditions = catalog({
  good: "Good", fair: "Fair", poor: "Poor", not_operating: "Not Operating",
}, "application");
export const mechanicalLocations = catalog({
  basement: "Basement", crawlspace: "Crawlspace", attic: "Attic", garage: "Garage",
  utility_room: "Utility Room", mechanical_closet: "Mechanical Closet",
  first_floor: "First Floor", second_floor: "Second Floor", third_floor: "Third Floor",
  exterior: "Exterior", other: "Other",
}, "application");
export const replacements = catalog({
  same: "Same as Existing", tankless: "On-Demand", heat_pump: "Heat Pump Water Heater",
  bradford_high_input: "Bradford High Input", other: "Other",
});
export const ventilationTypes = catalog({ exhaust: "Exhaust Only", supply: "Supply Only", hrv: "HRV", erv: "ERV", other: "Other" });
const legacySafetyObservations = catalog({
  recessed_lights: "Recessed Lights", bath_fans_unvented: "Bath Fans Need Venting",
  unvented_combustion: "Unvented Gas Fireplace or Appliance", dryer_vent: "Dryer Vent Needs Replacement",
  moisture: "Moisture / Visible Growth", active_leak: "Active Water Leak", standing_water: "Standing Water",
  mold_like: "Visible Mold-Like Growth", asbestos_suspected: "Asbestos Suspected",
  vermiculite_suspected: "Vermiculite Suspected", knob_and_tube: "Knob-and-Tube Wiring",
  combustion_concern: "Combustion Safety Concern", missing_co_alarm: "Missing CO Alarm",
  missing_smoke_alarm: "Missing Smoke Alarm", gas_leak_concern: "Gas Leak Concern",
  electrical_concern: "Electrical Safety Concern", structural_concern: "Structural Concern", other: "Other",
});
export const safetyObservations = Object.freeze([
  ...legacySafetyObservations,
  ...safetyCategories.flatMap(category => [...category.concerns]).filter(([code]) =>
    !legacySafetyObservations.some(entry => entry.code === code))
    .map(([code, label]) => Object.freeze({ code, label, source: "application" as const })),
] as const);
export const thermostatTypes = catalog({ manual: "Manual", programmable: "Programmable", smart: "Smart" });
export const billModes = catalog({ no_bills: "No Bills", simple: "Simple Entry", detailed: "Detailed Entry" });
export const accessStates = catalog({ accessed: "Accessed", inaccessible: "Inaccessible", partially_accessed: "Partially Accessed" }, "application");
export const wallSystems = catalog({
  exterior_main: "Exterior Main", exterior_addition: "Exterior Addition",
  garage_separation: "Garage Separation", other: "Other",
});
export const glassCoverage = catalog({ none: "None", partial: "Partial", mostly_glass: "Mostly Glass / Full Glass" });
export const floorTypes = catalog({ over_garage: "Over Garage", cantilever: "Cantilever / Overhang", over_crawlspace: "Floor Over Crawlspace", other: "Other" });
export const basementWallConditions = catalog({
  finished_insulated: "Finished Wall With Insulation", finished_uninsulated: "Finished Wall Without Insulation",
  fiberglass_blanket: "Fiberglass Blanket", unfinished: "Unfinished", other: "Other",
});
export const foundationAssemblyTypes = catalog({ wall: "Wall", rim_joist: "Rim Joist", slab: "Slab", floor_over: "Floor Over" }, "application");
export const componentRoles = catalog({ primary_heating: "Primary Heating", backup_heating: "Backup Heating", cooling: "Cooling", coil: "Coil" }, "application");
export const distributionBases = catalog({ custom: "Custom Percentages", approximate_paper_preset: "Approximate Paper Preset" }, "application");
export const leakageMethods = catalog({ assumed: "Assumed Leakage", measured: "Measured CFM25" });
export const leakageContexts = catalog({ total: "Total Leakage", to_outside: "Leakage to Outside" }, "application");
export const ductInsulationTypes = catalog({
  none: "No Insulation", fiberglass_1_in: "Fiberglass 1 in.", fiberglass_2_in: "Fiberglass 2 in.",
  duct_board_1_in: "Duct Board 1 in.", duct_board_2_in: "Duct Board 2 in.", bubble_wrap: "Bubble Wrap",
  measured_r: "Measured R-Value", other: "Other",
});
export const operatingSchedules = catalog({ continuous: "Continuous", intermittent: "Intermittent" });
export const cazTestingStates = catalog({ not_required: "Not Required", not_performed: "Not Performed", performed: "Performed" });
export const billingPeriodKinds = catalog({ meter_read: "Meter Read", delivery: "Delivery" }, "application");
export const thermostatModes = catalog({ heating: "Heating", cooling: "Cooling" });
export const thermostatPeriods = catalog({ day_occupied: "Day / Occupied", night_sleep: "Night / Sleep", away: "Away" });
export const contactKinds = catalog({ phone: "Phone", email: "Email" }, "application");
export const unconditionedFloorLocations = catalog({ none: "None", garage: "Over Garage", cantilever: "Cantilever / Overhang", both: "Both" });
export const leakTestStates = catalog({ not_tested: "Not Tested", tested: "Tested", not_applicable: "Not Applicable" }, "application");
export const shieldingTypes = catalog({ well_shielded: "Well Shielded", normal: "Normal", exposed: "Exposed" });

export const catalogs = Object.freeze({
  programs, jobTemplates, jobStages, attachedTypes, jobStatuses, billAvailability, retrievalMethods, concerns, homeTypes,
  orientations, foundationTypes, locations, assemblyLocations, fuels, insulationTypes, ceilingTypes,
  entranceTypes, wallConstruction, framingSizes, framingTypes, sidingTypes, glazingTypes, frameTypes, doorTypes,
  conditioning, crawlConditions, basementConditioningModes, crawlInsulationConfigurations,
  equipmentCategories, equipmentTypes, ventingTypes, flowDirections,
  waterHeaterTypes, replacements, ventilationTypes, safetyObservations, thermostatTypes, billModes,
  accessStates, wallSystems, glassCoverage, floorTypes, basementWallConditions, foundationAssemblyTypes,
  componentRoles, distributionBases, leakageMethods, leakageContexts, ductInsulationTypes, operatingSchedules,
  cazTestingStates, billingPeriodKinds, thermostatModes, thermostatPeriods, contactKinds,
  unconditionedFloorLocations, leakTestStates, shieldingTypes, distributionTypes, ductMaterials,
  equipmentConditions, mechanicalLocations,
});

// These are paper-form modeling assumptions, never measured test results or equipment defaults.
export const ductLeakageAssumptions = Object.freeze([
  { code: "very_leaky", label: "Very Leaky", percent: 30 },
  { code: "somewhat_leaky", label: "Somewhat Leaky", percent: 15 },
  { code: "well_sealed", label: "Well Sealed", percent: 6 },
  { code: "very_tight", label: "Very Tight", percent: 3 },
] as const);

export const confirmedPresets = Object.freeze({
  floorsAboveGrade: [1, 1.5, 2, 2.5, 3] as const,
  wallHeightFt: [8, 9, 10] as const,
  framingSpacingIn: [12, 16, 19.2, 24] as const,
});

export const ductLocationPresets = Object.freeze([
  { code: "conditioned", shares: [{ location: "conditioned", percent: 100 }] },
  { code: "attic", shares: [{ location: "attic", conditioning: "unconditioned", percent: 100 }] },
  { code: "basement", shares: [{ location: "basement", conditioning: "unconditioned", percent: 100 }] },
  { code: "crawlspace", shares: [{ location: "crawlspace", conditioning: "unconditioned", percent: 100 }] },
  ...(["basement", "attic", "crawlspace"] as const).map((location) => ({
    code: `${location}_conditioned`,
    shares: [{ location, conditioning: "unconditioned", percent: 50 }, { location: "conditioned", percent: 50 }],
  })),
  ...(["basement", "crawlspace"] as const).map((location) => ({
    code: `attic_${location}`,
    shares: [{ location: "attic", conditioning: "unconditioned", percent: 50 }, { location, conditioning: "unconditioned", percent: 50 }],
  })),
  { code: "conditioned_garage", shares: [{ location: "conditioned", percent: 70 }, { location: "garage", percent: 30 }] },
].map((preset) => Object.freeze({
  ...preset, basis: "approximate_paper_preset", source: "pdf",
  shares: Object.freeze(preset.shares.map((share) => Object.freeze(share))),
})));
