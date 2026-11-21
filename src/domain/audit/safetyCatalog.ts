// Application classifications informed by DOE WPN 22-7, not regulatory findings.
export const safetyCategories = [
  { id: 'moisture', title: 'Moisture & Water', icon: 'water-heater', concerns: [
    ['mold_like', 'Mold / Mildew'], ['bulk_water', 'Bulk Water Intrusion'], ['plumbing_leak', 'Plumbing Leak'],
    ['roof_leak', 'Roof Leak'], ['high_humidity', 'High Humidity'], ['condensation', 'Condensation'], ['poor_drainage', 'Poor Drainage'],
  ] },
  { id: 'structure', title: 'Structure & Building Condition', icon: 'building', concerns: [
    ['foundation_damage', 'Foundation Damage'], ['structural_concern', 'Structural Damage'], ['rot', 'Rot / Deterioration'],
    ['roof_damage', 'Roof Damage'], ['surface_damage', 'Damaged Walls / Floors / Ceilings'],
  ] },
  { id: 'materials', title: 'Hazardous Materials', icon: 'attention', concerns: [
    ['asbestos_suspected', 'Suspected Asbestos'], ['vermiculite_suspected', 'Vermiculite'], ['lead_paint', 'Lead Paint'],
    ['radon', 'Radon Concern'], ['voc', 'Chemical / VOC Concern'],
  ] },
  { id: 'electrical', title: 'Electrical', icon: 'settings', concerns: [
    ['knob_and_tube', 'Knob & Tube Wiring'], ['damaged_wiring', 'Exposed / Damaged Wiring'],
    ['panel', 'Electrical Panel Concern'], ['overheating', 'Overheating / Fire Hazard'], ['electrical_concern', 'Other Electrical Issue'],
  ] },
  { id: 'combustion', title: 'Combustion & Mechanical', icon: 'hvac-dhw', concerns: [
    ['gas_leak_concern', 'Gas Leak / Odor'], ['fuel_leak', 'Other Fuel Leak'], ['co', 'CO Concern'], ['improper_venting', 'Improper Venting'],
    ['spillage', 'Backdrafting / Spillage'], ['combustion_concern', 'Unsafe Heating Equipment'], ['unvented_combustion', 'Unvented Combustion Appliance'],
  ] },
  { id: 'air', title: 'Ventilation & Indoor Air Quality', icon: 'testing', concerns: [
    ['inadequate_ventilation', 'Inadequate Ventilation'], ['bath_fans_unvented', 'Improper Exhaust Termination'],
    ['dryer_vent', 'Dryer Vent Concern'], ['indoor_air', 'Poor Indoor Air Quality'],
  ] },
  { id: 'sanitation', title: 'Pests & Sanitation', icon: 'attention', concerns: [
    ['insects', 'Insects / Termites'], ['rodents', 'Rodents'], ['animals', 'Other Animals'], ['animal_waste', 'Animal Waste'],
    ['sanitation', 'Sewage / Unsanitary Conditions'],
  ] },
  { id: 'access', title: 'General Safety & Access', icon: 'job', concerns: [
    ['missing_smoke_alarm', 'Smoke Alarm Concern'], ['missing_co_alarm', 'CO Alarm Concern'], ['unsafe_access', 'Unsafe Access'],
    ['clearance', 'Clearance / Fire Hazard'], ['other', 'Other Safety Concern'],
  ] },
] as const

export const dispositions = [
  ['documented', 'Documented Concern'], ['follow_up', 'Follow-up / Further Evaluation Needed'],
  ['immediate', 'Immediate Safety Concern'], ['testing_stopped', 'Testing Deferred / Stopped'],
] as const
