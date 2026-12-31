import type { Exercise } from './types';

/**
 * Exercices à la machine ajoutés au programme PPL salle, illustrés par les
 * anciennes planches anatomiques weighttraining.guide (usage personnel).
 */
export const MACHINE_EXERCISES: readonly Exercise[] = [
  {
    id: 'machine-high-row',
    name: 'Rowing à la machine',
    muscles: 'Grand dorsal · rhomboïdes · trapèzes · deltoïde postérieur · biceps',
    muscleGroups: ['dos', 'biceps', 'epaules'],
    equipment: 'machine',
    level: 'intermediaire',
    sets: 4,
    reps: '8-10',
    rest: 120,
    tip: 'Assis, poitrine contre le dossier et pieds calés. Tire les poignées vers l’arrière en amenant les coudes derrière toi, serre les omoplates, puis reviens lentement sans arrondir le dos.',
    img: 'assets/machine-high-row.webp',
    alt: 'Rowing à la machine, poignées tirées vers l’arrière, vue de dos',
  },
  {
    id: 'machine-seated-crunch',
    name: 'Crunch assis à la machine',
    muscles: 'Grands droits · obliques',
    muscleGroups: ['abdos'],
    equipment: 'machine',
    level: 'debutant',
    sets: 3,
    reps: '12-15',
    rest: 60,
    tip: 'Assis, dos contre le dossier, poitrine contre le coussin et pieds calés. Enroule le buste vers le bas en contractant les abdos, marque une pause, puis remonte lentement sans tirer avec les bras.',
    img: 'assets/machine-seated-crunch.webp',
    alt: 'Crunch assis à la machine, buste enroulé vers le bas',
  },
  {
    id: 'machine-reverse-hyperextension',
    name: 'Hyperextension inversée à la machine',
    muscles: 'Grand fessier · ischio-jambiers · lombaires',
    muscleGroups: ['fessiers', 'ischio-jambiers', 'lombaires'],
    equipment: 'machine',
    level: 'intermediaire',
    sets: 4,
    reps: '10-12',
    rest: 90,
    tip: 'Installé face contre la machine, jambes calées entre les coussins et hanches dans le vide. Monte les talons en tendant les hanches et le bas du dos, contracte les fessiers, puis redescends lentement sans élan.',
    img: 'assets/machine-reverse-hyperextension.webp',
    alt: 'Hyperextension inversée à la machine, jambes relevées',
  },
  {
    id: 'machine-seated-hip-abduction',
    name: 'Abduction à la machine',
    muscles: 'Moyen fessier · petit fessier · grand fessier · piriforme',
    muscleGroups: ['fessiers'],
    equipment: 'machine',
    level: 'debutant',
    sets: 3,
    reps: '15-20',
    rest: 60,
    tip: 'Assis dans la machine, jambes à l’intérieur des coussins, dos calé. Écarte les genoux contre les coussins jusqu’à ouvrir les hanches, marque une pause, puis reviens lentement sans laisser les poids retomber.',
    img: 'assets/machine-seated-hip-abduction.webp',
    alt: 'Abduction des hanches à la machine, genoux écartés',
  },
];
