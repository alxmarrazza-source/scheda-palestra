// La scheda in uso dal 9/12/2026.
// rest = recupero in secondi; note = va attaccata alle ripetizioni; load = peso consigliato. Gli id uguali (polpacci, crunch-cavi) condividono lo storico tra i giorni.
const PLAN = {
  A: [
    { id: 'leg-press', name: 'Leg press', sets: 3, reps: '8-10', rest: 150 },
    { id: 'leg-curl-seduto', name: 'Leg curl seduto', sets: 3, reps: '10-12', rest: 120 },
    { id: 'panca-30', name: 'Spinte panca 30°', sets: 3, reps: '6-10', rest: 150 },
    { id: 'trazioni-larga', name: 'Trazioni presa larga', sets: 3, reps: '6-10', rest: 150, zavorra: true },
    { id: 'croci-cavi', name: 'Croci ai cavi', sets: 2, reps: '12-15', rest: 90 },
    { id: 'pulley-basso', name: 'Pulley basso', sets: 2, reps: '8-12', rest: 120 },
    { id: 'alzate-manubri', name: 'Alzate laterali manubri', sets: 3, reps: '12-15', rest: 90 },
    { id: 'ss-a', label: 'Superserie', rest: 90, parts: [
      { id: 'pushdown', name: 'Pushdown', sets: 2, reps: '10-12' },
      { id: 'curl-bilanciere', name: 'Curl bilanciere', sets: 2, reps: '8-12' }
    ] },
    { id: 'crunch-cavi', name: 'Crunch ai cavi', sets: 3, reps: '10-15', rest: 90 }
  ],
  B: [
    { id: 'stacco-rumeno', name: 'Stacco rumeno', sets: 3, reps: '8-10', rest: 150 },
    { id: 'leg-extension', name: 'Leg extension', sets: 3, reps: '12-15', rest: 90 },
    { id: 'dips', name: 'Dips', sets: 3, reps: '6-10', rest: 150, zavorra: true },
    { id: 'rematore-petto', name: 'Rematore con supporto al petto', sets: 3, reps: '8-10', rest: 150 },
    { id: 'chest-press', name: 'Chest press', sets: 2, reps: '8-12', rest: 120 },
    { id: 'lat-neutra', name: 'Lat machine presa neutra', sets: 2, reps: '10-12', rest: 120, load: '70-75 kg' },
    { id: 'deltoidi-posteriori', name: 'Deltoidi posteriori', sets: 3, reps: '12-15', rest: 90 },
    { id: 'polpacci', name: 'Polpacci', sets: 3, reps: '10-15', rest: 60 },
    { id: 'ss-b', label: 'Superserie ai cavi', rest: 90, parts: [
      { id: 'estensioni-testa', name: 'Estensioni sopra la testa', sets: 2, reps: '10-12' },
      { id: 'curl-cavi', name: 'Curl', sets: 2, reps: '10-12' }
    ] }
  ],
  C: [
    { id: 'bulgarian', name: 'Bulgarian con manubri', sets: 3, reps: '8-12', rest: 120, note: 'per gamba' },
    { id: 'leg-curl', name: 'Leg curl', sets: 3, reps: '10-12', rest: 120 },
    { id: 'trazioni-neutra', name: 'Trazioni presa neutra', sets: 3, reps: '8-10', rest: 150, zavorra: true },
    { id: 'incline-press', name: 'Incline chest press', sets: 3, reps: '8-10', rest: 150 },
    { id: 'pulley-larga', name: 'Pulley presa larga', sets: 2, reps: '10-12', rest: 120 },
    { id: 'alzate-cavi', name: 'Alzate laterali ai cavi', sets: 3, reps: '12-15', rest: 90 },
    { id: 'polpacci', name: 'Polpacci', sets: 3, reps: '12-15', rest: 60 },
    { id: 'ss-c', label: 'Superserie', rest: 90, parts: [
      { id: 'pushdown-corda', name: 'Pushdown corda', sets: 2, reps: '12-15' },
      { id: 'hammer-curl', name: 'Hammer curl', sets: 2, reps: '10-12' }
    ] },
    { id: 'crunch-cavi', name: 'Crunch ai cavi', sets: 3, reps: '10-15', rest: 90 }
  ]
};
