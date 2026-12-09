function buildSyntheticPage(pageNumber, width, height, tokens) {
  const words = tokens.map(({ text, x, y, w = 80, h = 18 }) => ({
    symbols: text.split('').map((ch) => ({ text: ch })),
    boundingBox: {
      vertices: [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h }
      ]
    }
  }));
  return {
    pageNumber,
    width,
    height,
    blocks: [{ paragraphs: [{ words }] }]
  };
}

/**
 * 24+ purely synthetic completed paper enrollment packets covering:
 * - EN modern table layout (clean, middle names, compound surnames, apt/unit, 2nd guardian, clinical notes)
 * - ES modern table layout (ambiguous dates, Spanish labels & sex values)
 * - EN legacy pre-versioned inline-fill layout (Name+Sex row 1, DOB+Age+Grade row 2, Colo Spgs, ✓ Yes, no Version footer)
 * - ES legacy inline-fill layout
 * - OCR noise, 2-digit years, label leakage, skewed coordinates, conflicts, missing signatures, unknown templates
 * Zero real PHI — 100% synthetic fictitious data.
 */
export const SYNTHETIC_PACKETS = [
  {
    id: 'pkt-01-en-table-standard',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Maya Elena Carter",
      'Date of Birth: 04/12/2015   Age: 11',
      'Sex: Female   Grade: 5th',
      'Address: 1420 Pinecrest Ave Apt 3B',
      'City: Denver   State: CO   Zip: 80205',
      'Are you the legal parent or custodian of the above-named minor? Yes',
      'I have a legal right to obtain treatment for the above-named minor: Yes',
      'Parent/Guardian: Nora Carter  (303) 555-0142  nora.carter@example.test',
      'Other parent/guardian: David Carter  (303) 555-0199\ndavid.carter@example.test',
      'How long has this been a concern? About 6 months since changing schools',
      'What do you hope to gain from counseling? Better coping skills for classroom anxiety',
      'Has anything been helpful in the past? Short breaks with the counselor',
      'Primary Insurance Company: Anthem BCBS   Member ID: ABC998877',
      'Your Printed Name: Nora Carter   Relationship to Client: Mother   Date: 11/14/2026',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Maya', middleName: 'Elena', lastName: 'Carter',
      dateOfBirth: '2015-04-12', gender: 'Female', grade: '5th',
      street: '1420 Pinecrest Ave', apt: 'Apt 3B', city: 'Denver', state: 'CO', zip: '80205',
      guardianCount: 2, hasAdditionalResponses: true
    }
  },
  {
    id: 'pkt-02-en-legacy-inline-2digit-year',
    category: 'en_legacy_inline',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name Mateo Luis Navarro   Dependent's Sex M",
      "Dependent's Date of Birth 02/18/17   Dependent's Age 9   Dependent's Grade 4th",
      "Dependent's Address 4810 Timberline Drive",
      "Dependent's City Colo Spgs   State CO   Zip Code 80918",
      '• Are you the legal parent or custodian of the above-named minor? ✓ Yes ___ No',
      '• I have a legal right to obtain treatment for the above-named minor: ✓ Yes ___ No',
      'Parent/Guardian: Sofia Navarro 719-555-0114 sofia.navarro@example.test',
      'Other parent/guardian: Carlos Navarro 719-555-0188',
      'History of abuse/neglect: No',
      'Medical Information: Mild seasonal asthma, uses inhaler as needed',
      'How long has this been a concern? Since start of 4th grade'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_legacy_inline_en',
      isLegacyPreVersioned: true,
      firstName: 'Mateo', middleName: 'Luis', lastName: 'Navarro',
      dateOfBirth: '2017-02-18', gender: 'Male', grade: '4th',
      street: '4810 Timberline Drive', city: 'Colorado Springs', state: 'CO', zip: '80918',
      guardianCount: 2, hasAdditionalResponses: true
    }
  },
  {
    id: 'pkt-03-en-legacy-inline-ocr-zip-noise',
    category: 'en_legacy_inline',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name Chloe Grace Morales   Dependent's Sex F",
      "Dependent's Date of Birth 09/05/16   Dependent's Age 10   Dependent's Grade 5th",
      "Dependent's Address 2150 Mesa Ridge Rd Unit 12",
      "Dependent's City Colo. Spgs.   State CO   Zip Code 8O922",
      'Are you the legal parent or custodian? Yes',
      'Parent/Guardian: Rachel Morales 719-555-0171 rachel.morales@example.test'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_legacy_inline_en',
      isLegacyPreVersioned: true,
      firstName: 'Chloe', middleName: 'Grace', lastName: 'Morales',
      dateOfBirth: '2016-09-05', gender: 'Female', grade: '5th',
      street: '2150 Mesa Ridge Rd', apt: 'Unit 12', city: 'Colorado Springs', state: 'CO', zip: '80922',
      guardianCount: 1, needsConfirmationZip: true
    }
  },
  {
    id: 'pkt-04-en-compound-surname-suffix',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Gabriel Antonio De La Cruz Jr.",
      'Date of Birth: 11/23/2013   Age: 13',
      'Sex: Boy   Grade: 7th',
      'Address: 904 Cedar Creek Blvd',
      'City: Pueblo   State: CO   Zip: 81001',
      'Parent/Guardian: Elena De La Cruz 719-555-0122',
      'Version 2.0'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Gabriel', middleName: 'Antonio', lastName: 'De La Cruz', suffix: 'Jr.',
      dateOfBirth: '2013-11-23', gender: 'Male', grade: '7th',
      street: '904 Cedar Creek Blvd', city: 'Pueblo', state: 'CO', zip: '81001',
      guardianCount: 1
    }
  },
  {
    id: 'pkt-05-es-table-standard',
    category: 'es_table',
    rawText: [
      'CUESTIONARIO DE ADMISIÓN',
      'Nombre del Dependiente: Lucía Isabel Herrera',
      'Fecha de Nacimiento: 19/08/2014   Edad: 12',
      'Sexo: Femenino   Grado: 6',
      'Dirección: 330 Oakwood St Apt 4',
      'Ciudad: Aurora   Estado: CO   Código Postal: 80010',
      'Padre/Tutor: Carmen Herrera 303-555-0134 carmen.herrera@example.test',
      'Otro padre/tutor: Roberto Herrera 303-555-0155',
      'Versión 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_es',
      firstName: 'Lucía', middleName: 'Isabel', lastName: 'Herrera',
      dateOfBirth: '2014-08-19', gender: 'Female', grade: '6',
      street: '330 Oakwood St', apt: 'Apt 4', city: 'Aurora', state: 'CO', zip: '80010',
      guardianCount: 2
    }
  },
  {
    id: 'pkt-06-es-ambiguous-date',
    category: 'es_table',
    rawText: [
      'CUESTIONARIO DE ADMISIÓN',
      'Nombre del Dependiente: Diego Morales',
      'Fecha de Nacimiento: 04/07/2016',
      'Sexo: Masculino   Grado: 4',
      'Dirección: 712 Maple Dr',
      'Ciudad: Greeley   Estado: CO   Código Postal: 80631',
      'Versión 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_es',
      firstName: 'Diego', lastName: 'Morales',
      dateAmbiguous: true, gender: 'Male', grade: '4',
      street: '712 Maple Dr', city: 'Greeley', state: 'CO', zip: '80631'
    }
  },
  {
    id: 'pkt-07-en-single-line-full-address',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Owen Brooks",
      'Date of Birth: March 7, 2015',
      'Sex: M   Grade: 5',
      'Address: 5500 Academy Blvd #204, Colorado Springs, CO 80918',
      'Parent/Guardian: Hannah Brooks 719-555-0190',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Owen', lastName: 'Brooks',
      dateOfBirth: '2015-03-07', gender: 'Male', grade: '5',
      street: '5500 Academy Blvd', apt: '#204', city: 'Colorado Springs', state: 'CO', zip: '80918'
    }
  },
  {
    id: 'pkt-08-en-address-leakage-guard',
    category: 'en_legacy_inline',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name Hannah Mae Lin   Dependent's Sex Girl",
      "Dependent's Date of Birth 06/21/2018   Dependent's Age 8   Dependent's Grade 2nd",
      "Dependent's Address 882 Willow Bend Way  Are you the legal parent or custodian",
      "Dependent's City Fountain   State CO   Zip Code 80817",
      'Parent/Guardian: Mei Lin 719-555-0166 mei.lin@example.test'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_legacy_inline_en',
      firstName: 'Hannah', middleName: 'Mae', lastName: 'Lin',
      dateOfBirth: '2018-06-21', gender: 'Female', grade: '2nd',
      street: '882 Willow Bend Way', city: 'Fountain', state: 'CO', zip: '80817',
      noPromptLeakInAddress: true
    }
  },
  {
    id: 'pkt-09-en-behavioral-checklist-clinical',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Caleb Foster",
      'Date of Birth: 08/30/2012',
      'Sex: Male   Grade: 8th',
      'Address: 118 Summit View Ln',
      'City: Woodland Park   State: CO   Zip: 80863',
      'History of abuse/neglect: Yes',
      'If yes, please explain: Prior foster placement in 2021, now with adoptive parents',
      'Please check all that apply: [x] Anxiety  [x] Trouble sleeping  [x] Difficulty concentrating',
      'How long has this been a concern? 1 year',
      'What do you hope to gain from counseling? Emotional regulation and sleep routines',
      'Has anything been helpful in the past? Play therapy in 3rd grade',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Caleb', lastName: 'Foster',
      dateOfBirth: '2012-08-30', gender: 'Male', grade: '8th',
      clinicalReviewRequired: true,
      hasAdditionalResponses: true,
      minBehavioralItems: 3
    }
  },
  {
    id: 'pkt-10-en-page5-signer-conflict',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Ava Bennett",
      'Date of Birth: 01/15/2016',
      'Sex: Female   Grade: 4th',
      'Address: 420 Garden Ave',
      'City: Denver   State: CO   Zip: 80206',
      'Parent/Guardian: Laura Bennett 303-555-0102',
      'Your Printed Name: Marcus Bennett   Relationship to Client: Father',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Ava', lastName: 'Bennett',
      dateOfBirth: '2016-01-15', gender: 'Female', grade: '4th',
      signerConflictFlagged: true
    }
  },
  {
    id: 'pkt-11-en-spatial-legacy-inline-bbox',
    category: 'spatial_legacy_inline',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name Noah Reed   Dependent's Sex M",
      "Dependent's Date of Birth 10/03/17   Dependent's Age 9   Dependent's Grade 3rd",
      "Dependent's Address 605 Birch St",
      "Dependent's City Colo Spgs   State CO   Zip Code 80909"
    ].join('\n'),
    pages: [
      buildSyntheticPage(1, 1000, 1400, [
        { text: "Dependent's", x: 60, y: 200, w: 90 }, { text: 'Name', x: 155, y: 200, w: 50 },
        { text: 'Noah', x: 220, y: 200, w: 60 }, { text: 'Reed', x: 290, y: 200, w: 60 },
        { text: "Dependent's", x: 600, y: 200, w: 90 }, { text: 'Sex', x: 695, y: 200, w: 35 },
        { text: 'M', x: 745, y: 200, w: 20 },
        { text: "Dependent's", x: 60, y: 250, w: 90 }, { text: 'Date', x: 155, y: 250, w: 40 },
        { text: 'of', x: 200, y: 250, w: 20 }, { text: 'Birth', x: 225, y: 250, w: 45 },
        { text: '10/03/17', x: 280, y: 250, w: 95 },
        { text: "Dependent's", x: 460, y: 250, w: 90 }, { text: 'Age', x: 555, y: 250, w: 35 },
        { text: '9', x: 600, y: 250, w: 18 },
        { text: "Dependent's", x: 670, y: 250, w: 90 }, { text: 'Grade', x: 765, y: 250, w: 55 },
        { text: '3rd', x: 830, y: 250, w: 40 },
        { text: "Dependent's", x: 60, y: 300, w: 90 }, { text: 'Address', x: 155, y: 300, w: 70 },
        { text: '605', x: 235, y: 300, w: 40 }, { text: 'Birch', x: 280, y: 300, w: 55 }, { text: 'St', x: 340, y: 300, w: 25 },
        { text: "Dependent's", x: 60, y: 350, w: 90 }, { text: 'City', x: 155, y: 350, w: 40 },
        { text: 'Colo', x: 210, y: 350, w: 50 }, { text: 'Spgs', x: 268, y: 350, w: 55 },
        { text: 'State', x: 480, y: 350, w: 45 }, { text: 'CO', x: 535, y: 350, w: 35 },
        { text: 'Zip', x: 650, y: 350, w: 35 }, { text: 'Code', x: 690, y: 350, w: 45 },
        { text: '80909', x: 745, y: 350, w: 65 }
      ])
    ],
    expected: {
      templateId: 'school_intake_legacy_inline_en',
      firstName: 'Noah', lastName: 'Reed',
      dateOfBirth: '2017-10-03', gender: 'Male', grade: '3rd',
      street: '605 Birch St', city: 'Colorado Springs', state: 'CO', zip: '80909',
      hasBboxProvenance: true
    }
  },
  {
    id: 'pkt-12-en-preferred-name-parentheses',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Elizabeth \"Lizzie\" Marie Parker",
      'Date of Birth: 05/19/2014',
      'Sex: Female   Grade: 6th',
      'Address: 99 Canyon Rd',
      'City: Manitou Springs   State: CO   Zip: 80829',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Elizabeth', middleName: 'Marie', lastName: 'Parker', preferredName: 'Lizzie',
      dateOfBirth: '2014-05-19', gender: 'Female', grade: '6th'
    }
  },
  {
    id: 'pkt-13-en-nonbinary-sex',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Rowan Taylor",
      'Date of Birth: 12/01/2011',
      'Sex: Non-binary   Grade: 9th',
      'Address: 740 Pearl St',
      'City: Boulder   State: CO   Zip: 80302',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Rowan', lastName: 'Taylor',
      dateOfBirth: '2011-12-01', gender: 'Non-binary', grade: '9th'
    }
  },
  {
    id: 'pkt-14-en-ocr-dob-spacing',
    category: 'en_legacy_inline',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name Julian Hayes   Dependent's Sex M",
      "Dependent's Date of Birth O4 / 15 / 18   Dependent's Age 8   Dependent's Grade 2nd",
      "Dependent's Address 3100 Austin Bluffs Pkwy",
      "Dependent's City Colorado Springs   State CO   Zip Code 80918"
    ].join('\n'),
    expected: {
      templateId: 'school_intake_legacy_inline_en',
      firstName: 'Julian', lastName: 'Hayes',
      dateOfBirth: '2018-04-15', gender: 'Male', grade: '2nd',
      needsConfirmationDob: true
    }
  },
  {
    id: 'pkt-15-en-van-der-compound-surname',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Clara Rose Van Der Berg",
      'Date of Birth: 07/22/2015',
      'Sex: F   Grade: 5th',
      'Address: 210 Alpine Way',
      'City: Fort Collins   State: CO   Zip: 80525',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Clara', middleName: 'Rose', lastName: 'Van Der Berg',
      dateOfBirth: '2015-07-22', gender: 'Female', grade: '5th'
    }
  },
  {
    id: 'pkt-16-es-legacy-inline',
    category: 'es_legacy_inline',
    rawText: [
      'CUESTIONARIO DE ADMISIÓN',
      'Nombre del Dependiente Mateo Cruz   Sexo del Dependiente M',
      'Fecha de Nacimiento del Dependiente 25/11/16   Edad 9   Grado 4',
      'Dirección del Dependiente 1820 Cheyenne Rd',
      'Ciudad Colo Spgs   Estado CO   Código Postal 80906',
      'Padre/Tutor: Rosa Cruz 719-555-0148 rosa.cruz@example.test'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_legacy_inline_es',
      isLegacyPreVersioned: true,
      firstName: 'Mateo', lastName: 'Cruz',
      dateOfBirth: '2016-11-25', gender: 'Male', grade: '4',
      city: 'Colorado Springs', state: 'CO', zip: '80906'
    }
  },
  {
    id: 'pkt-17-en-three-guardians-multiline',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Liam Scott",
      'Date of Birth: 03/14/2017',
      'Sex: M   Grade: 3rd',
      'Address: 88 Meadowbrook Dr',
      'City: Monument   State: CO   Zip: 80132',
      'Parent/Guardian: Sarah Scott 719-555-0105 sarah.scott@example.test',
      'Other parent/guardian: Kevin Scott 719-555-0106\nGrandmother: Diane Scott 719-555-0107',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Liam', lastName: 'Scott',
      dateOfBirth: '2017-03-14', gender: 'Male', grade: '3rd',
      guardianCount: 3
    }
  },
  {
    id: 'pkt-18-en-blank-optional-cells',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Zoe Alvarez",
      'Date of Birth: 10/10/2015',
      'Sex:   Grade: 5th',
      'Address: 451 Elm St',
      'City: Denver   State: CO   Zip: 80220',
      'Parent/Guardian: Paula Alvarez 303-555-0193',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Zoe', lastName: 'Alvarez',
      dateOfBirth: '2015-10-10', gender: '', grade: '5th'
    }
  },
  {
    id: 'pkt-19-en-month-name-dob',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Harper Quinn",
      'Date of Birth: Sept 28, 2016',
      'Sex: Female   Grade: 4th',
      'Address: 1200 Cascade Ave',
      'City: Colorado Springs   State: CO   Zip: 80903',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Harper', lastName: 'Quinn',
      dateOfBirth: '2016-09-28', gender: 'Female', grade: '4th'
    }
  },
  {
    id: 'pkt-20-en-optional-roi-denials',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Ethan Kim",
      'Date of Birth: 02/04/2014',
      'Sex: Male   Grade: 6th',
      'Address: 777 Summit Dr',
      'City: Littleton   State: CO   Zip: 80120',
      'DENY: Principal Smith',
      'DENY: Coach Davis',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Ethan', lastName: 'Kim',
      dateOfBirth: '2014-02-04', gender: 'Male', grade: '6th',
      minDenials: 1
    }
  },
  {
    id: 'pkt-21-en-kindergarten-grade',
    category: 'en_legacy_inline',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name Aria Patel   Dependent's Sex F",
      "Dependent's Date of Birth 08/11/20   Dependent's Age 6   Dependent's Grade K",
      "Dependent's Address 910 Vista Grande Dr",
      "Dependent's City Colo Spgs   State CO   Zip Code 80917"
    ].join('\n'),
    expected: {
      templateId: 'school_intake_legacy_inline_en',
      firstName: 'Aria', lastName: 'Patel',
      dateOfBirth: '2020-08-11', gender: 'Female', grade: 'K',
      city: 'Colorado Springs', state: 'CO', zip: '80917'
    }
  },
  {
    id: 'pkt-22-en-hyphenated-surname',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Miles Avery Rivera-Lopez",
      'Date of Birth: 06/02/2013',
      'Sex: Male   Grade: 7th',
      'Address: 3440 Fillmore St',
      'City: Colorado Springs   State: CO   Zip: 80904',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Miles', middleName: 'Avery', lastName: 'Rivera-Lopez',
      dateOfBirth: '2013-06-02', gender: 'Male', grade: '7th'
    }
  },
  {
    id: 'pkt-23-unknown-template-graceful',
    category: 'unknown_template',
    rawText: [
      'COMMUNITY COUNSELING REFERRAL SHEET',
      'Student: Jordan Blake',
      'DOB: 03/03/2015',
      'School: Valley Elementary'
    ].join('\n'),
    expected: {
      templateId: 'unknown_template'
    }
  },
  {
    id: 'pkt-24-en-full-insurance-table-and-notes',
    category: 'en_table',
    rawText: [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name: Sadie Mae Cooper",
      'Date of Birth: 11/09/2015',
      'Sex: Female   Grade: 5th',
      'Address: 1625 Barnes Rd Suite 2B',
      'City: Colorado Springs   State: CO   Zip: 80922',
      'Parent/Guardian: Megan Cooper 719-555-0133 megan.cooper@example.test',
      'Medical Information: Wears glasses; mild peanut allergy',
      'How long has this been a concern? 4 months',
      'What do you hope to gain from counseling? Confidence making friends',
      'Has anything been helpful in the past? Art club after school',
      'Version 2.1'
    ].join('\n'),
    expected: {
      templateId: 'school_intake_table_en',
      firstName: 'Sadie', middleName: 'Mae', lastName: 'Cooper',
      dateOfBirth: '2015-11-09', gender: 'Female', grade: '5th',
      street: '1625 Barnes Rd', apt: 'Suite 2B', city: 'Colorado Springs', state: 'CO', zip: '80922',
      hasAdditionalResponses: true
    }
  }
];

