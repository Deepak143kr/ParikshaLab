import { ExamId, ExamPreset } from '../types'

export const EXAM_PRESETS: Record<ExamId, ExamPreset> = {
  'ssc-cgl-t1': {
    id: 'ssc-cgl-t1',
    name: 'SSC CGL Tier 1',
    fullName: 'Staff Selection Commission — Combined Graduate Level (Tier 1)',
    board: 'SSC',
    totalQuestions: 100,
    totalMarks: 200,
    durationMinutes: 60,
    positiveMarks: 2,
    negativeMarks: 0.5,
    negativeLabel: '-0.50',
    hasSectionalTiming: true,
    defaultSectionalLock: false,
    accentColor: '#1d4ed8',
    description: '100 Qs • 200 Marks • 60 Mins (optional 15-min sectional lock) • +2 / -0.50',
    sections: [
      {
        id: 'reasoning',
        name: 'General Intelligence & Reasoning',
        shortName: 'Reasoning',
        questionCount: 25,
        durationMinutes: 15,
        keywords: [
          'series', 'analogy', 'syllogism', 'coding', 'decoded', 'blood relation',
          'direction', 'mirror image', 'water image', 'dice', 'cube', 'venn',
          'odd one out', 'missing number', 'seating', 'statement', 'conclusion',
          'alphabet', 'matrix', 'paper folding', 'embedded figure', 'pattern',
          'arrangement', 'calendar', 'clock', 'figure', 'related word', 'number pair',
        ],
      },
      {
        id: 'ga',
        name: 'General Awareness',
        shortName: 'Gen. Awareness',
        questionCount: 25,
        durationMinutes: 15,
        keywords: [
          'constitution', 'article', 'amendment', 'parliament', 'president',
          'prime minister', 'river', 'mountain', 'dynasty', 'empire', 'battle',
          'mughal', 'maurya', 'gupta', 'british', 'independence', 'gandhi',
          'festival', 'dance', 'classical', 'award', 'nobel', 'bharat ratna',
          'olympic', 'cricket', 'football', 'trophy', 'budget', 'rbi', 'gdp',
          'inflation', 'vitamin', 'disease', 'cell', 'planet', 'atmosphere',
          'capital', 'currency', 'headquarters', 'ministry', 'scheme', 'yojana',
          'census', 'national park', 'biosphere', 'element', 'periodic table',
        ],
      },
      {
        id: 'quant',
        name: 'Quantitative Aptitude',
        shortName: 'Quant',
        questionCount: 25,
        durationMinutes: 15,
        keywords: [
          'percentage', 'profit', 'loss', 'discount', 'simple interest',
          'compound interest', 'ratio', 'proportion', 'average', 'speed',
          'distance', 'train', 'boat', 'stream', 'time and work', 'pipes',
          'cistern', 'triangle', 'circle', 'chord', 'tangent', 'trigonometry',
          'sin', 'cos', 'tan', 'cot', 'sec', 'algebra', 'polynomial',
          'cylinder', 'cone', 'sphere', 'hemisphere', 'volume', 'surface area',
          'hcf', 'lcm', 'divisible', 'remainder', 'unit digit', 'mixture',
          'alligation', 'partnership', 'pie chart', 'bar graph', 'histogram',
        ],
      },
      {
        id: 'english',
        name: 'English Comprehension',
        shortName: 'English',
        questionCount: 25,
        durationMinutes: 15,
        keywords: [
          'synonym', 'antonym', 'idiom', 'phrase', 'one-word', 'substitution',
          'spelling', 'misspelt', 'grammatical error', 'passive voice', 'active voice',
          'indirect speech', 'direct speech', 'narration', 'cloze test',
          'fill in the blank', 'sentence improvement', 'jumbled', 'para jumble',
          'rearrange', 'comprehension', 'passage', 'appropriate meaning',
          'most appropriate word', 'correct tense', 'no substitution required',
        ],
      },
    ],
  },

  'ssc-chsl-t1': {
    id: 'ssc-chsl-t1',
    name: 'SSC CHSL Tier 1',
    fullName: 'Staff Selection Commission — Combined Higher Secondary Level (Tier 1)',
    board: 'SSC',
    totalQuestions: 100,
    totalMarks: 200,
    durationMinutes: 60,
    positiveMarks: 2,
    negativeMarks: 0.5,
    negativeLabel: '-0.50',
    hasSectionalTiming: true,
    defaultSectionalLock: false,
    accentColor: '#0f766e',
    description: '100 Qs • 200 Marks • 60 Mins (optional 15-min sectional lock) • +2 / -0.50',
    sections: [
      {
        id: 'english',
        name: 'English Language',
        shortName: 'English',
        questionCount: 25,
        durationMinutes: 15,
        keywords: [
          'synonym', 'antonym', 'idiom', 'phrase', 'one-word', 'substitution',
          'spelling', 'misspelt', 'grammatical error', 'passive voice', 'active voice',
          'indirect speech', 'direct speech', 'cloze', 'fill in the blank',
          'sentence improvement', 'jumbled', 'rearrange', 'no substitution',
        ],
      },
      {
        id: 'reasoning',
        name: 'General Intelligence',
        shortName: 'Reasoning',
        questionCount: 25,
        durationMinutes: 15,
        keywords: [
          'series', 'analogy', 'syllogism', 'coding', 'blood relation', 'direction',
          'mirror image', 'dice', 'venn', 'odd one out', 'missing number', 'pattern',
          'paper folding', 'embedded', 'alphabet', 'calendar', 'clock', 'statement',
        ],
      },
      {
        id: 'quant',
        name: 'Quantitative Aptitude',
        shortName: 'Quant',
        questionCount: 25,
        durationMinutes: 15,
        keywords: [
          'percentage', 'profit', 'loss', 'discount', 'interest', 'ratio',
          'average', 'speed', 'distance', 'train', 'work', 'triangle', 'circle',
          'sin', 'cos', 'tan', 'algebra', 'volume', 'area', 'hcf', 'lcm', 'divisible',
        ],
      },
      {
        id: 'ga',
        name: 'General Awareness',
        shortName: 'Gen. Awareness',
        questionCount: 25,
        durationMinutes: 15,
        keywords: [
          'constitution', 'article', 'river', 'dynasty', 'dance', 'festival',
          'award', 'olympic', 'budget', 'rbi', 'vitamin', 'disease', 'capital',
          'national park', 'scheme', 'census', 'ministry', 'planet', 'element',
        ],
      },
    ],
  },

  'rrb-ntpc-cbt1': {
    id: 'rrb-ntpc-cbt1',
    name: 'RRB NTPC CBT 1',
    fullName: 'Railway Recruitment Board — NTPC (UG & Graduate) CBT 1',
    board: 'RRB',
    totalQuestions: 100,
    totalMarks: 100,
    durationMinutes: 90,
    positiveMarks: 1,
    negativeMarks: 1 / 3,
    negativeLabel: '-1/3',
    hasSectionalTiming: false,
    defaultSectionalLock: false,
    accentColor: '#b45309',
    description: '100 Qs • 100 Marks • 90 Mins • +1 / -1/3 Negative Marking',
    sections: [
      {
        id: 'maths',
        name: 'Mathematics',
        shortName: 'Mathematics',
        questionCount: 30,
        keywords: [
          'percentage', 'profit', 'loss', 'discount', 'simple interest',
          'compound interest', 'ratio', 'proportion', 'average', 'speed',
          'distance', 'train', 'boat', 'time and work', 'pipes', 'cistern',
          'triangle', 'circle', 'rectangle', 'square', 'sin', 'cos', 'tan',
          'algebra', 'equation', 'cylinder', 'cone', 'sphere', 'volume',
          'surface area', 'perimeter', 'hcf', 'lcm', 'divisible', 'fraction',
          'decimal', 'median', 'mode', 'mean', 'standard deviation', 'age',
          'simplify', 'value of', 'evaluate', 'x =', 'x+', 'x-', '√',
        ],
      },
      {
        id: 'reasoning',
        name: 'General Intelligence & Reasoning',
        shortName: 'Reasoning',
        questionCount: 30,
        keywords: [
          'series', 'analogy', 'syllogism', 'coding', 'code language', 'decoded',
          'blood relation', 'sister', 'brother', 'father', 'mother', 'daughter',
          'direction', 'north', 'south', 'east', 'west', 'venn', 'odd one out',
          'missing number', 'seating', 'row', 'circular table', 'statement',
          'conclusion', 'assumption', 'argument', 'alphabet', 'interchange',
          'mathematical operators', 'rank', 'position', 'calendar', 'clock',
          'related to', 'same way as', 'different from', 'mirror', 'dice',
        ],
      },
      {
        id: 'ga',
        name: 'General Awareness',
        shortName: 'Gen. Awareness',
        questionCount: 40,
        keywords: [
          'constitution', 'article', 'amendment', 'parliament', 'lok sabha',
          'rajya sabha', 'president', 'governor', 'river', 'dam', 'mountain',
          'plateau', 'soil', 'forest', 'dynasty', 'empire', 'battle', 'treaty',
          'congress', 'viceroy', 'gandhi', 'festival', 'dance', 'temple',
          'award', 'prize', 'nobel', 'sports', 'cup', 'trophy', 'championship',
          'isro', 'satellite', 'missile', 'computer', 'cpu', 'ram', 'rom', 'os',
          'protocol', 'http', 'shortcut', 'excel', 'vitamin', 'disease', 'acid',
          'base', 'ph', 'atomic', 'periodic', 'isotope', 'newton', 'ohm', 'si unit',
          'frequency', 'velocity', 'photosynthesis', 'hormone', 'enzyme', 'blood',
          'rbi', 'gdp', 'niti', 'five year plan', 'census', 'scheme', 'headquarters',
          'railway', 'zone', 'minister', 'appointed', 'who was', 'which of the following',
        ],
      },
    ],
  },

  'rrb-ntpc-cbt2': {
    id: 'rrb-ntpc-cbt2',
    name: 'RRB NTPC CBT 2',
    fullName: 'Railway Recruitment Board — NTPC CBT 2',
    board: 'RRB',
    totalQuestions: 120,
    totalMarks: 120,
    durationMinutes: 90,
    positiveMarks: 1,
    negativeMarks: 1 / 3,
    negativeLabel: '-1/3',
    hasSectionalTiming: false,
    defaultSectionalLock: false,
    accentColor: '#9a3412',
    description: '120 Qs • 120 Marks • 90 Mins • +1 / -1/3 Negative Marking',
    sections: [
      {
        id: 'maths',
        name: 'Mathematics',
        shortName: 'Mathematics',
        questionCount: 35,
        keywords: [
          'percentage', 'profit', 'loss', 'interest', 'ratio', 'average',
          'speed', 'distance', 'train', 'work', 'triangle', 'circle', 'sin',
          'cos', 'tan', 'algebra', 'volume', 'hcf', 'lcm', 'simplify', 'mean',
        ],
      },
      {
        id: 'reasoning',
        name: 'General Intelligence & Reasoning',
        shortName: 'Reasoning',
        questionCount: 35,
        keywords: [
          'series', 'analogy', 'syllogism', 'coding', 'blood relation',
          'direction', 'seating', 'statement', 'conclusion', 'assumption',
          'interchange', 'rank', 'calendar', 'clock', 'related to', 'puzzle',
        ],
      },
      {
        id: 'ga',
        name: 'General Awareness',
        shortName: 'Gen. Awareness',
        questionCount: 50,
        keywords: [
          'constitution', 'article', 'river', 'dynasty', 'festival', 'award',
          'isro', 'computer', 'vitamin', 'disease', 'si unit', 'rbi', 'gdp',
          'scheme', 'railway', 'headquarters', 'census', 'which of the following',
        ],
      },
    ],
  },

  'rrb-group-d': {
    id: 'rrb-group-d',
    name: 'RRB Group D',
    fullName: 'Railway Recruitment Board — Level 1 (Group D)',
    board: 'RRB',
    totalQuestions: 100,
    totalMarks: 100,
    durationMinutes: 90,
    positiveMarks: 1,
    negativeMarks: 1 / 3,
    negativeLabel: '-1/3',
    hasSectionalTiming: false,
    defaultSectionalLock: false,
    accentColor: '#7c3aed',
    description: '100 Qs • 100 Marks • 90 Mins • +1 / -1/3 Negative Marking',
    sections: [
      {
        id: 'science',
        name: 'General Science',
        shortName: 'Gen. Science',
        questionCount: 25,
        keywords: [
          'ohm', 'watt', 'joule', 'newton', 'si unit', 'velocity', 'acceleration',
          'force', 'momentum', 'lens', 'mirror', 'focal', 'refraction', 'resistance',
          'current', 'voltage', 'magnetic', 'acid', 'base', 'salt', 'ph', 'reaction',
          'oxidation', 'reduction', 'periodic table', 'atomic', 'valency', 'isotope',
          'metal', 'non-metal', 'alloy', 'carbon', 'hydrocarbon', 'cell', 'mitochondria',
          'chromosome', 'dna', 'photosynthesis', 'xylem', 'phloem', 'hormone',
          'vitamin', 'disease', 'enzyme', 'heart', 'kidney', 'nerve', 'respiration',
          'chemical formula', 'atomic number', 'element', 'gas', 'compound',
        ],
      },
      {
        id: 'maths',
        name: 'Mathematics',
        shortName: 'Mathematics',
        questionCount: 25,
        keywords: [
          'percentage', 'profit', 'loss', 'discount', 'interest', 'ratio',
          'average', 'speed', 'distance', 'train', 'time and work', 'pipes',
          'triangle', 'circle', 'sin', 'cos', 'tan', 'algebra', 'quadratic',
          'cylinder', 'cone', 'sphere', 'volume', 'hcf', 'lcm', 'fraction',
          'simplify', 'evaluate', 'sum of', 'perimeter', 'area of',
        ],
      },
      {
        id: 'reasoning',
        name: 'General Intelligence & Reasoning',
        shortName: 'Reasoning',
        questionCount: 30,
        keywords: [
          'series', 'analogy', 'syllogism', 'coding', 'blood relation',
          'direction', 'venn', 'odd one out', 'missing', 'seating', 'statement',
          'conclusion', 'assumption', 'alphabet', 'interchange', 'calendar',
          'clock', 'rank', 'related to', 'puzzle', 'floor',
        ],
      },
      {
        id: 'ga',
        name: 'General Awareness & Current Affairs',
        shortName: 'GA & CA',
        questionCount: 20,
        keywords: [
          'constitution', 'article', 'parliament', 'president', 'governor',
          'chief minister', 'river', 'mountain', 'history', 'dynasty', 'battle',
          'award', 'prize', 'sports', 'olympic', 'cricket', 'budget', 'rbi',
          'scheme', 'yojana', 'festival', 'dance', 'temple', 'capital', 'index',
        ],
      },
    ],
  },

  custom: {
    id: 'custom',
    name: 'Custom Exam',
    fullName: 'Custom Exam Blueprint',
    board: 'Custom',
    totalQuestions: 50,
    totalMarks: 50,
    durationMinutes: 45,
    positiveMarks: 1,
    negativeMarks: 0.25,
    negativeLabel: '-0.25',
    hasSectionalTiming: false,
    defaultSectionalLock: false,
    accentColor: '#334155',
    description: 'Configure your own timer, marks per question & negative marking',
    sections: [
      {
        id: 'general',
        name: 'General',
        shortName: 'General',
        questionCount: 50,
        keywords: [],
      },
    ],
  },
}

export const EXAM_LIST: ExamPreset[] = [
  EXAM_PRESETS['rrb-ntpc-cbt1'],
  EXAM_PRESETS['rrb-group-d'],
  EXAM_PRESETS['ssc-cgl-t1'],
  EXAM_PRESETS['ssc-chsl-t1'],
  EXAM_PRESETS['rrb-ntpc-cbt2'],
  EXAM_PRESETS['custom'],
]

export function detectExamFromText(text: string): ExamId | null {
  const sample = text.slice(0, 6000).toLowerCase()
  if (/ntpc/.test(sample) && /cbt[\s-]*2/.test(sample)) return 'rrb-ntpc-cbt2'
  if (/ntpc|non[\s-]*technical popular/.test(sample)) return 'rrb-ntpc-cbt1'
  if (/group[\s-]*d|rrc[\s-]*level[\s-]*1|level[\s-]*1\s*posts/.test(sample)) return 'rrb-group-d'
  if (/chsl|combined higher secondary/.test(sample)) return 'ssc-chsl-t1'
  if (/cgl|combined graduate level/.test(sample)) return 'ssc-cgl-t1'
  if (/rrb|railway recruitment/.test(sample)) return 'rrb-ntpc-cbt1'
  if (/staff selection commission|\bssc\b/.test(sample)) return 'ssc-cgl-t1'
  return null
}

export function classifyQuestionSection(
  questionText: string,
  optionsText: string,
  examId: ExamId,
  fallbackIndex?: number,
  totalCount?: number
): string {
  const preset = EXAM_PRESETS[examId]
  if (!preset || preset.sections.length <= 1) {
    return preset?.sections[0]?.name || 'General'
  }

  const combined = `${questionText} ${optionsText}`.toLowerCase()

  // Strong structural clues
  if (examId === 'ssc-cgl-t1' || examId === 'ssc-chsl-t1') {
    const englishSection = preset.sections.find((s) => s.id === 'english')
    if (
      englishSection &&
      /(synonym|antonym|idiom|one-word|spelling|misspelt|passive voice|active voice|indirect speech|direct speech|cloze|grammatically|no substitution|select the most appropriate option to fill|given sentence has been divided into segments)/i.test(
        combined
      )
    ) {
      return englishSection.name
    }
  }

  // Quantitative/Maths formula clue
  if (
    /[=+\-×÷√^%]{1}.*\d|\bsin\s*[θa-z0-9]|\bcos\s*[θa-z0-9]|\btan\s*[θa-z0-9]|₹|rs\.?\s*\d+\s*(profit|loss|interest|discount|cost|selling)|\b\d+\s*km\/h|\b\d+\s*m\/s/i.test(
      combined
    )
  ) {
    const mathSec = preset.sections.find((s) => s.id === 'maths' || s.id === 'quant')
    if (mathSec && !/(series|code language|interchange|mathematical operators|clock|mirror)/i.test(combined)) {
      return mathSec.name
    }
  }

  let bestSection = preset.sections[0]
  let bestScore = 0

  for (const section of preset.sections) {
    let score = 0
    for (const kw of section.keywords) {
      if (combined.includes(kw)) {
        score += kw.includes(' ') ? 2.5 : 1.2
      }
    }
    if (score > bestScore) {
      bestScore = score
      bestSection = section
    }
  }

  if (bestScore >= 1.2) return bestSection.name

  // Fallback by proportional index if no keyword matches
  if (fallbackIndex !== undefined && totalCount && totalCount > 0) {
    const ratio = fallbackIndex / totalCount
    let acc = 0
    const totalBlueprint = preset.sections.reduce((s, sec) => s + sec.questionCount, 0)
    for (const sec of preset.sections) {
      acc += sec.questionCount / totalBlueprint
      if (ratio < acc) return sec.name
    }
    return preset.sections[preset.sections.length - 1].name
  }

  return preset.sections[0].name
}

export function formatNegativeMarks(neg: number): string {
  if (neg === 0) return '0'
  if (Math.abs(neg - 1 / 3) < 0.01) return '-1/3'
  if (Math.abs(neg - 0.25) < 0.001) return '-0.25'
  if (Math.abs(neg - 0.5) < 0.001) return '-0.50'
  return `-${neg.toFixed(2).replace(/\.?0+$/, '')}`
}

export function roundScore(n: number): number {
  return Math.round(n * 100) / 100
}
