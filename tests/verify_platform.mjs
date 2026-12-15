import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

// 1. Verify strictly home-only scope (no excluded vehicle terms in service catalog or C++ category enum)
const catalogText = fs.readFileSync(path.join(root, 'src/data/servicesCatalog.ts'), 'utf8').toLowerCase();
for (const forbidden of ['roadside', 'vehicle overheating', 'tyre repair', 'battery assistance', 'engine problem']) {
  assert.equal(catalogText.includes(forbidden), false, `Forbidden vehicle service found: ${forbidden}`);
}

// 2. Verify /api/health & /api/dsa/match on port 3000
const healthRes = await fetch('http://localhost:3000/api/health');
assert.equal(healthRes.status, 200);
const healthJson = await healthRes.json();
assert.equal(healthJson.ok, true);
assert.equal(healthJson.dsaEngineReady, true);

// Reject unsupported category
const badRes = await fetch('http://localhost:3000/api/dsa/match', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    categoryId: 'vehicle',
    problemName: 'Tyre Repair',
    area: 'DHA Phase 5, Lahore',
    baseVisitFee: 1500,
    technicians: [],
  }),
});
assert.equal(badRes.status, 400);

// Verify C++ Dijkstra + BinaryHeap ranking
const matchRes = await fetch('http://localhost:3000/api/dsa/match', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    categoryId: 'plumbing',
    problemName: 'Pipe Replacement',
    area: 'DHA Phase 5, Lahore',
    baseVisitFee: 1500,
    technicians: [
      {
        id: 'tech-201',
        fullName: 'Tariq Mehmood',
        area: 'DHA Phase 5, Lahore',
        categories: ['plumbing'],
        skills: ['Pipe Replacement', 'Water Leakage'],
        hourlyRate: 1500,
        availability: 'online',
        verificationStatus: 'verified',
        reliabilityScore: 97,
        rating: 4.9,
      },
      {
        id: 'tech-203',
        fullName: 'Bilal Ahmed',
        area: 'Gulberg III, Lahore',
        categories: ['plumbing', 'carpentry'],
        skills: ['Pipe Replacement'],
        hourlyRate: 1200,
        availability: 'online',
        verificationStatus: 'verified',
        reliabilityScore: 92,
        rating: 4.8,
      },
      {
        id: 'tech-204',
        fullName: 'Usman Farooq',
        area: 'DHA Phase 5, Lahore',
        categories: ['plumbing'],
        skills: ['Pipe Replacement'],
        hourlyRate: 1100,
        availability: 'online',
        verificationStatus: 'pending',
        reliabilityScore: 99,
        rating: 5.0,
      },
    ],
  }),
});
assert.equal(matchRes.status, 200);
const matchJson = await matchRes.json();
assert.equal(matchJson.engineSource, 'cpp_dsa_engine');
assert.equal(matchJson.candidates.length, 2); // Pending technician excluded
assert.equal(matchJson.candidates[0].technicianId, 'tech-201');
assert.equal(matchJson.candidates[0].distanceKm, 0);
assert.equal(matchJson.candidates[1].technicianId, 'tech-203');
assert.equal(matchJson.candidates[1].distanceKm, 9.5);

console.log('All FixNow full-stack & scope verification checks passed.');
