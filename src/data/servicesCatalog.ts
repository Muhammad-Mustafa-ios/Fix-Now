import { ServiceCategory } from '../types/fixnow';

/**
 * Format currency in Pakistani Rupees (PKR).
 */
export function formatPKR(amount: number): string {
  return `Rs. ${amount.toLocaleString('en-PK')}`;
}

/**
 * Service catalog strictly scoped to residential Home Repair & Maintenance services.
 * Vehicle-related services are strictly excluded.
 */
export const HOME_SERVICE_CATEGORIES: ServiceCategory[] = [
  {
    id: 'electrical',
    name: 'Electrical Services',
    tagline: 'Safe wiring, switchboards, and UPS connections',
    description:
      'Qualified residential electricians for DB breaker troubleshooting, UPS/inverter changeover wiring, concealed fault tracing, and switch repairs.',
    problems: [
      {
        id: 'elec-electrician',
        categoryId: 'electrical',
        name: 'Electrician',
        shortDescription:
          'General home electrical inspection, DB breaker trips, load balancing, and outlet diagnostics.',
        typicalDuration: '45 – 90 mins',
        baseVisitFee: 1000,
        safetyNote: 'Switch off the main DB breaker and UPS output before inspecting any sparking panel.',
        includedChecks: [
          'Main distribution board (DB) & breaker voltage test',
          'Earthing and continuity inspection',
          'AC, water motor, and geyser load check',
        ],
      },
      {
        id: 'elec-wiring',
        categoryId: 'electrical',
        name: 'Wiring Faults',
        shortDescription:
          'Locate and repair short circuits, burnt concealed wires, flickering lights, and overloaded lines.',
        typicalDuration: '60 – 120 mins',
        baseVisitFee: 1500,
        safetyNote: 'If you smell burning PVC insulation, isolate the room MCB immediately and keep clear.',
        includedChecks: [
          'Phase-to-neutral fault & continuity trace',
          'Junction box & main board terminal tightening',
          'Damaged copper cable replacement & insulation',
        ],
      },
      {
        id: 'elec-switch',
        categoryId: 'electrical',
        name: 'Switch Repair',
        shortDescription:
          'Replace burnt wall switches, 20A/32A AC power sockets, dimmer modules, and loose boards.',
        typicalDuration: '30 – 60 mins',
        baseVisitFee: 800,
        safetyNote: 'Never run room heaters, irons, or ACs on loose or heated wall sockets.',
        includedChecks: [
          'Socket polarity & earthing verification',
          'Switch plate, breaker, or 20A socket replacement',
          'Thermal & load safety check',
        ],
      },
      {
        id: 'elec-ups',
        categoryId: 'electrical',
        name: 'UPS & Inverter Setup',
        shortDescription:
          'Install or troubleshoot home UPS/inverter changeover wiring, battery terminals, and priority backup rooms.',
        typicalDuration: '60 – 120 mins',
        baseVisitFee: 1500,
        safetyNote: 'Disconnect AC mains and battery leads before altering inverter changeover wiring.',
        includedChecks: [
          'Inverter output & charging voltage check',
          'Backup load isolation from heavy appliances',
          'Terminal tightness and surge fuse inspection',
        ],
      },
    ],
  },
  {
    id: 'plumbing',
    name: 'Plumbing Services',
    tagline: 'Leak repairs, pipe fittings, and water line care',
    description:
      'Experienced residential plumbers for concealed leak detection, PPR/PVC pipe replacement, water tank fittings, and bathroom or kitchen repairs.',
    problems: [
      {
        id: 'plumb-leakage',
        categoryId: 'plumbing',
        name: 'Water Leakage',
        shortDescription:
          'Pinpoint and seal leaking sink mixers, washroom joints, wall seepage, and tank valves.',
        typicalDuration: '45 – 75 mins',
        baseVisitFee: 1200,
        safetyNote: 'Close the angle valve or overhead tank gate valve to prevent wall dampness.',
        includedChecks: [
          'Joint moisture & line pressure inspection',
          'Spindle, gasket, Teflon, and washer replacement',
          'Post-repair leak & pressure hold check',
        ],
      },
      {
        id: 'plumb-pipe',
        categoryId: 'plumbing',
        name: 'Pipe Replacement',
        shortDescription:
          'Replace rusted GI pipes, cracked PPR hot/cold lines, and main water risers.',
        typicalDuration: '90 – 150 mins',
        baseVisitFee: 2000,
        safetyNote: 'Switch off the geyser and water pump before draining main supply lines.',
        includedChecks: [
          'Damaged pipe section isolation & removal',
          'Heat-fused PPR or pressure-rated PVC fitting',
          'Full flow & joint pressure test',
        ],
      },
      {
        id: 'plumb-repair',
        categoryId: 'plumbing',
        name: 'Plumbing Repair',
        shortDescription:
          'Fix clogged kitchen/bath drains, low tap pressure, running flush cisterns, and trap assemblies.',
        typicalDuration: '40 – 80 mins',
        baseVisitFee: 1000,
        safetyNote: 'Avoid pouring harsh acid drain cleaners before inspection of PVC trap joints.',
        includedChecks: [
          'P-trap, cistern siphon, and gate valve check',
          'Blockage clearance & water pressure tuning',
          'Fixture alignment & waterproof sealing',
        ],
      },
      {
        id: 'plumb-tank',
        categoryId: 'plumbing',
        name: 'Tank & Valve Service',
        shortDescription:
          'Fix overflowing overhead water tanks, faulty float valves, and non-return suction valves.',
        typicalDuration: '45 – 90 mins',
        baseVisitFee: 1200,
        safetyNote: 'Turn off the water motor switch before inspecting rooftop tank float valves.',
        includedChecks: [
          'Float ball & overflow line adjustment',
          'Non-return valve & union joint sealing',
          'Supply pressure flow verification',
        ],
      },
    ],
  },
  {
    id: 'appliance',
    name: 'Appliance & Cooling',
    tagline: 'AC servicing, geysers, and home water pumps',
    description:
      'Home appliance technicians for seasonal AC jet servicing, gas/electric geyser repairs, and domestic water motor maintenance.',
    problems: [
      {
        id: 'app-ac',
        categoryId: 'appliance',
        name: 'AC General Service',
        shortDescription:
          'Indoor & outdoor coil pressure wash, drain line clearance, and cooling performance check.',
        typicalDuration: '60 – 90 mins',
        baseVisitFee: 2000,
        safetyNote: 'Turn off the AC breaker before removing indoor filters or washing outdoor fins.',
        includedChecks: [
          'Evaporator & condenser pressure cleaning',
          'Drain pipe flush & airflow check',
          'Ampere draw & cooling temperature reading',
        ],
      },
      {
        id: 'app-geyser',
        categoryId: 'appliance',
        name: 'Geyser Repair',
        shortDescription:
          'Fix gas pilot ignition issues, electric thermostat faults, heating elements, and safety valves.',
        typicalDuration: '45 – 90 mins',
        baseVisitFee: 1500,
        safetyNote: 'Close the gas valve or turn off electric supply immediately if overheating occurs.',
        includedChecks: [
          'Thermostat & safety cut-off check',
          'Burner/element cleaning & pressure relief test',
          'Hot water outlet flow inspection',
        ],
      },
      {
        id: 'app-motor',
        categoryId: 'appliance',
        name: 'Water Motor Service',
        shortDescription:
          'Repair noisy home water pumps, worn capacitors, air-lock priming, and pressure switches.',
        typicalDuration: '45 – 90 mins',
        baseVisitFee: 1500,
        safetyNote: 'Keep the pump housing dry and switch off mains power before touching motor wiring.',
        includedChecks: [
          'Capacitor & winding continuity test',
          'Impeller & suction seal inspection',
          'Automatic pressure switch calibration',
        ],
      },
    ],
  },
  {
    id: 'carpentry',
    name: 'Carpentry & Handyman',
    tagline: 'Doors, locks, cabinets, and fixture mounting',
    description:
      'Skilled home carpenters and handymen for door alignment, lock installation, kitchen cabinet hinges, and clean wall mounting.',
    problems: [
      {
        id: 'carp-door',
        categoryId: 'carpentry',
        name: 'Door & Lock Repair',
        shortDescription:
          'Fix jamming wooden doors, replace deadbolts or handle locks, and realign loose frames.',
        typicalDuration: '45 – 75 mins',
        baseVisitFee: 1200,
        safetyNote: 'Keep spare keys accessible while replacing or adjusting main entry lock cylinders.',
        includedChecks: [
          'Hinge alignment & frame clearance adjustment',
          'Lock cylinder & latch strike fitting',
          'Smooth close and latch verification',
        ],
      },
      {
        id: 'carp-cabinet',
        categoryId: 'carpentry',
        name: 'Cabinet & Hinge Fix',
        shortDescription:
          'Repair sagging kitchen cabinet shutters, hydraulic hinges, drawer channels, and wardrobe doors.',
        typicalDuration: '45 – 90 mins',
        baseVisitFee: 1200,
        safetyNote: 'Empty heavy crockery from overhead cabinet shelves before hinge replacement.',
        includedChecks: [
          'Hydraulic & soft-close hinge adjustment',
          'Drawer runner alignment & screw reinforcement',
          'Handle tightening & shutter leveling',
        ],
      },
      {
        id: 'carp-mount',
        categoryId: 'carpentry',
        name: 'Wall Mounting & Drilling',
        shortDescription:
          'Level and anchor TV brackets, curtain rods, mirrors, bathroom shelves, and wall frames safely.',
        typicalDuration: '30 – 60 mins',
        baseVisitFee: 1000,
        safetyNote: 'Confirm there are no concealed electrical conduits or water lines behind drilling points.',
        includedChecks: [
          'Spirit-level alignment & wall plug selection',
          'Heavy-duty anchor fastening',
          'Load stability & clean-up check',
        ],
      },
    ],
  },
];
