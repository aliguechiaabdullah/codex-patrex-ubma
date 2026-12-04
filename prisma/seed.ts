import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import {
  PrismaClient,
  ReservationStatus,
  RoomCondition,
  RoomStatus,
  RoomType,
  UsageType,
  UrgencyLevel,
  MaintenanceStatus,
  MaintenanceInterventionType,
  TicketCategory,
} from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey).digest("hex");
}

function algiersDateStr(offsetDays: number): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export async function runSeed() {
  console.log("[seed] Resetting & seeding Patrex campus database...");

  // Guard: dev/demo only unless explicitly forced
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_PROD_SEED !== "true") {
    throw new Error("Refusing to run dev seed in production without ALLOW_PROD_SEED=true");
  }

  // Clean tables in dependency order
  await prisma.$transaction([
    prisma.auditLog.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.reservationHistory.deleteMany(),
    prisma.reservation.deleteMany(),
    prisma.recurrenceSeries.deleteMany(),
    prisma.maintenanceTimeline.deleteMany(),
    prisma.maintenanceTicket.deleteMany(),
    prisma.contractInspection.deleteMany(),
    prisma.contractRoom.deleteMany(),
    prisma.maintenanceContract.deleteMany(),
    prisma.conditionFinding.deleteMany(),
    prisma.conditionReport.deleteMany(),
    prisma.propertyPlan.deleteMany(),
    prisma.roomAllocationHistory.deleteMany(),
    prisma.externalRentalWindow.deleteMany(),
    prisma.roomScheduleException.deleteMany(),
    prisma.roomOpeningSchedule.deleteMany(),
    prisma.roomTypeTariff.deleteMany(),
    prisma.room.deleteMany(),
    prisma.floor.deleteMany(),
    prisma.block.deleteMany(),
    prisma.building.deleteMany(),
    prisma.apiClient.deleteMany(),
    prisma.systemSettings.deleteMany(),
    prisma.user.deleteMany(),
    prisma.organizationalUnit.deleteMany(),
    prisma.faculty.deleteMany(),
    prisma.university.deleteMany(),
  ]);

  // 1. University & Faculties (Faculty A: FAC-SI, Faculty B: FAC-SCI)
  const uni = await prisma.university.create({
    data: {
      code: "UBMA",
      name: "Université Badji Mokhtar Annaba",
      nameEn: "Badji Mokhtar University Annaba",
      nameAr: "جامعة باجي مختار عنابة",
      city: "Annaba",
    },
  });

  const [faculty, facultyB] = await Promise.all([
    prisma.faculty.create({
      data: {
        universityId: uni.id,
        code: "FAC-SI",
        name: "Faculté des Sciences de l'Ingéniorat",
        nameEn: "Faculty of Engineering Sciences",
        nameAr: "كلية علوم الهندسة",
      },
    }),
    prisma.faculty.create({
      data: {
        universityId: uni.id,
        code: "FAC-SCI",
        name: "Faculté des Sciences",
        nameEn: "Faculty of Sciences",
        nameAr: "كلية العلوم",
      },
    }),
  ]);

  // 2. Organizational Units across Faculty A & Faculty B
  const [
    unitInfo,
    unitMeca,
    unitLabIa,
    unitService,
    unitFaculty,
    unitRectorate,
    unitMath,
    unitPhys,
    unitServiceB,
    unitFacultyB,
  ] = await Promise.all([
    prisma.organizationalUnit.create({
      data: {
        facultyId: faculty.id,
        code: "DEPT-INFO",
        name: "Département Informatique",
        nameEn: "Computer Science Department",
        nameAr: "قسم الإعلام الآلي",
        type: "DEPARTMENT",
      },
    }),
    prisma.organizationalUnit.create({
      data: {
        facultyId: faculty.id,
        code: "DEPT-MECA",
        name: "Département Génie Mécanique",
        nameEn: "Mechanical Engineering Department",
        nameAr: "قسم الهندسة الميكانيكية",
        type: "DEPARTMENT",
      },
    }),
    prisma.organizationalUnit.create({
      data: {
        facultyId: faculty.id,
        code: "LAB-IA",
        name: "Laboratoire Systèmes Intelligents & IA",
        nameEn: "Intelligent Systems & AI Lab",
        nameAr: "مخبر الأنظمة الذكية والذكاء الاصطناعي",
        type: "LAB",
      },
    }),
    prisma.organizationalUnit.create({
      data: {
        facultyId: faculty.id,
        code: "SRV-PATRIMOINE",
        name: "Service Patrimoine & Maintenance (ATS Fac. SI)",
        nameEn: "Property & Maintenance Office (Eng. Faculty ATS)",
        nameAr: "مصلحة الممتلكات والصيانة (كلية الهندسة)",
        type: "SERVICE",
      },
    }),
    prisma.organizationalUnit.create({
      data: {
        facultyId: faculty.id,
        code: "DEC-SI",
        name: "Décanat Faculté SI (Faculté A)",
        nameEn: "Engineering Faculty Deanery (Faculty A)",
        nameAr: "عمادة كلية علوم الهندسة (الكلية أ)",
        type: "FACULTY_ADMIN",
      },
    }),
    prisma.organizationalUnit.create({
      data: {
        facultyId: faculty.id,
        code: "RECTORAT",
        name: "Rectorat de l'Université",
        nameEn: "University Rectorate",
        nameAr: "رئاسة الجامعة",
        type: "RECTORATE",
      },
    }),
    prisma.organizationalUnit.create({
      data: {
        facultyId: facultyB.id,
        code: "DEPT-MATH",
        name: "Département Mathématiques",
        nameEn: "Mathematics Department",
        nameAr: "قسم الرياضيات",
        type: "DEPARTMENT",
      },
    }),
    prisma.organizationalUnit.create({
      data: {
        facultyId: facultyB.id,
        code: "DEPT-PHYS",
        name: "Département Physique",
        nameEn: "Physics Department",
        nameAr: "قسم الفيزياء",
        type: "DEPARTMENT",
      },
    }),
    prisma.organizationalUnit.create({
      data: {
        facultyId: facultyB.id,
        code: "SRV-SCI",
        name: "Service Maintenance (ATS Fac. Sciences)",
        nameEn: "Maintenance Office (Sciences Faculty ATS)",
        nameAr: "مصلحة الصيانة (كلية العلوم)",
        type: "SERVICE",
      },
    }),
    prisma.organizationalUnit.create({
      data: {
        facultyId: facultyB.id,
        code: "DEC-SCI",
        name: "Décanat Faculté Sciences (Faculté B)",
        nameEn: "Sciences Faculty Deanery (Faculty B)",
        nameAr: "عمادة كلية العلوم (الكلية ب)",
        type: "FACULTY_ADMIN",
      },
    }),
  ]);

  // 3. Users (all roles across Faculty A & Faculty B)
  const pwHash = await bcrypt.hash("Patrex2026!", 10);

  const [
    studentUser,
    teacherUser,
    teacherMecaUser,
    teacherMathUser,
    atsUser,
    atsMecaUser,
    atsBUser,
    deptHeadUser,
    deptMecaHeadUser,
    deptMathHeadUser,
    facultyUser,
    facultyBUser,
    rectorateUser,
    labDirectorUser,
  ] = await Promise.all([
    prisma.user.create({
      data: {
        email: "student@patrex.local",
        passwordHash: pwHash,
        fullName: "Yacine Benali",
        fullNameAr: "ياسين بن علي",
        role: "STUDENT",
        unitId: unitInfo.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "teacher@patrex.local",
        passwordHash: pwHash,
        fullName: "Dr. Samira Khelifi",
        fullNameAr: "د. سميرة خليفي",
        role: "TEACHER",
        unitId: unitInfo.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "teacher.meca@patrex.local",
        passwordHash: pwHash,
        fullName: "Dr. Karim Boudiaf",
        fullNameAr: "د. كريم بوضياف",
        role: "TEACHER",
        unitId: unitMeca.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "teacher.math@patrex.local",
        passwordHash: pwHash,
        fullName: "Dr. Amine Boubekeur",
        fullNameAr: "د. أمين بوبكر",
        role: "TEACHER",
        unitId: unitMath.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "ats@patrex.local",
        passwordHash: pwHash,
        fullName: "Nabil Mansouri (ATS Fac. SI)",
        fullNameAr: "نبيل منصوري",
        role: "ATS_STAFF",
        unitId: unitService.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "ats.meca@patrex.local",
        passwordHash: pwHash,
        fullName: "Rami Toumi (ATS Méca)",
        fullNameAr: "رامي تومي",
        role: "ATS_STAFF",
        unitId: unitMeca.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "ats.b@patrex.local",
        passwordHash: pwHash,
        fullName: "Tariq Khelifa (ATS Fac. Sciences)",
        fullNameAr: "طارق خليفة",
        role: "ATS_STAFF",
        unitId: unitServiceB.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "dept.info@patrex.local",
        passwordHash: pwHash,
        fullName: "Pr. Adel Ferhat (Chef Dép. Info)",
        fullNameAr: "أ.د عادل فرحات",
        role: "DEPT_HEAD",
        unitId: unitInfo.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "dept.meca@patrex.local",
        passwordHash: pwHash,
        fullName: "Pr. Salim Belaid (Chef Dép. Méca)",
        fullNameAr: "أ.د سليم بلعيد",
        role: "DEPT_HEAD",
        unitId: unitMeca.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "dept.math@patrex.local",
        passwordHash: pwHash,
        fullName: "Pr. Houda Gharbi (Chef Dép. Math)",
        fullNameAr: "أ.د هدى غربي",
        role: "DEPT_HEAD",
        unitId: unitMath.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "faculty@patrex.local",
        passwordHash: pwHash,
        fullName: "Pr. Nadia Hamdi (Faculté A — SI)",
        fullNameAr: "أ.د نادية حمدي",
        role: "FACULTY",
        unitId: unitFaculty.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "faculty.b@patrex.local",
        passwordHash: pwHash,
        fullName: "Pr. Mourad Mansour (Faculté B — Sciences)",
        fullNameAr: "أ.د مراد منصور",
        role: "FACULTY",
        unitId: unitFacultyB.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "rectorate@patrex.local",
        passwordHash: pwHash,
        fullName: "Pr. Mourad Ziani (Rectorat)",
        fullNameAr: "أ.د مراد زياني",
        role: "RECTORATE",
        unitId: unitRectorate.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "lab.dir@patrex.local",
        passwordHash: pwHash,
        fullName: "Dr. Leila Bouzid (Dir. Labo IA)",
        fullNameAr: "د. ليلى بوزيد",
        role: "LAB_DIRECTOR",
        unitId: unitLabIa.id,
      },
    }),
  ]);

  // Keep reference to heads to avoid unused variable lint if needed
  void deptMecaHeadUser;
  void deptMathHeadUser;
  void facultyBUser;
  void atsBUser;

  // 4. System Settings & API Clients (R2 & R6)
  // Policy: No automatic approval on creation (autoApproveUsageTypes is empty; all requests start as REQUESTED)
  await prisma.systemSettings.create({
    data: {
      id: 1,
      priorityOrder: ["REGULAR_CLASS", "EXAM", "EVENT", "MEETING", "FREE_USE", "EXTERNAL_RENTAL"],
      autoApproveUsageTypes: [],
      openingHour: "07:30",
      closingHour: "21:00",
      enforceOpeningHours: true,
      underusedThresholdPercent: 30,
      updatedById: rectorateUser.id,
    },
  });

  // Hourly tariff rates by room type (SPORTS_SPACE intentionally missing tariff to surface explicit missing-tariff handling)
  await prisma.roomTypeTariff.createMany({
    data: [
      { roomType: "AMPHITHEATER", hourlyRateDzd: 6500 },
      { roomType: "VIDEOCONFERENCE", hourlyRateDzd: 4500 },
      { roomType: "TEACHING_LAB", hourlyRateDzd: 3500 },
      { roomType: "MEETING_ROOM", hourlyRateDzd: 3000 },
      { roomType: "TD_TP", hourlyRateDzd: 1800 },
      { roomType: "SPORTS_SPACE", hourlyRateDzd: null },
    ],
  });

  await Promise.all([
    prisma.apiClient.create({
      data: {
        name: "R2 — Système Emploi du Temps",
        systemCode: "R2",
        keyHash: hashApiKey("patrex-r2-timetable-dev-key-2026"),
        keyPrefix: "patrex-r2",
        defaultUserId: teacherUser.id,
      },
    }),
    prisma.apiClient.create({
      data: {
        name: "R6 — Gestion Événements Scientifiques",
        systemCode: "R6",
        keyHash: hashApiKey("patrex-r6-events-dev-key-2026"),
        keyPrefix: "patrex-r6",
        defaultUserId: teacherMathUser.id,
      },
    }),
  ]);

  // 5. Buildings -> Blocks -> Floors
  const buildingsData = [
    {
      facultyId: faculty.id,
      code: "BAT-A",
      name: "Bâtiment A — Sciences & Amphis",
      nameEn: "Building A — Sciences & Lecture Halls",
      nameAr: "المبنى أ — العلوم والمدرجات",
      constructionYear: 2004,
      totalAreaSqm: 4200,
    },
    {
      facultyId: faculty.id,
      code: "BAT-B",
      name: "Bâtiment B — Informatique & Labos",
      nameEn: "Building B — Computer Science & Labs",
      nameAr: "المبنى ب — الإعلام الآلي والمخابر",
      constructionYear: 2012,
      totalAreaSqm: 3600,
    },
    {
      facultyId: faculty.id,
      code: "BAT-C",
      name: "Bâtiment C — Conférences & Sport",
      nameEn: "Building C — Conferences & Sports",
      nameAr: "المبنى ج — المحاضرات والرياضة",
      constructionYear: 2018,
      totalAreaSqm: 2900,
    },
    {
      facultyId: facultyB.id,
      code: "BAT-D",
      name: "Bâtiment D — Mathématiques & Physique",
      nameEn: "Building D — Mathematics & Physics",
      nameAr: "المبنى د — الرياضيات والفيزياء",
      constructionYear: 2015,
      totalAreaSqm: 3100,
    },
  ];

  const buildings: Array<{ id: string; facultyId: string; code: string; floors: Array<{ id: string; blockId: string; levelNumber: number }> }> = [];

  for (const bd of buildingsData) {
    const b = await prisma.building.create({
      data: {
        ...bd,
        address: "Campus Sidi Amar, Annaba",
      },
    });
    const blk = await prisma.block.create({
      data: {
        buildingId: b.id,
        code: `${bd.code}-BLK1`,
        name: "Bloc Principal",
      },
    });
    const fl0 = await prisma.floor.create({
      data: { blockId: blk.id, levelNumber: 0, label: "RDC" },
    });
    const fl1 = await prisma.floor.create({
      data: { blockId: blk.id, levelNumber: 1, label: "1er Étage" },
    });
    const fl2 = await prisma.floor.create({
      data: { blockId: blk.id, levelNumber: 2, label: "2ème Étage" },
    });
    buildings.push({
      id: b.id,
      facultyId: b.facultyId,
      code: b.code,
      floors: [fl0, fl1, fl2],
    });
  }

  // 6. Seed 44 Rooms across Faculty A & Faculty B (including unallocated rooms & 2 in maintenance)
  interface RoomBlueprint {
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    type: RoomType;
    bIdx: number;
    fIdx: number;
    normalCap: number;
    maxCap: number;
    facilities: string[];
    wheelchair: boolean;
    freeUse: boolean;
    unitId: string | null;
    staffId: string;
    status: RoomStatus;
    condition: RoomCondition | null;
    areaSqm: number;
    year: number | null;
    value: number | null;
    externalRentEligible?: boolean;
  }

  const blueprints: RoomBlueprint[] = [
    // Building A (14 rooms)
    { code: "AMPHI-A", name: "Amphithéâtre Ibn Khaldoun", nameEn: "Ibn Khaldoun Amphitheater", nameAr: "مدرج ابن خلدون", type: "AMPHITHEATER", bIdx: 0, fIdx: 0, normalCap: 180, maxCap: 220, facilities: ["projector", "sound_system", "ac", "wifi"], wheelchair: true, freeUse: false, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 320, year: 2004, value: 45000000, externalRentEligible: true },
    { code: "AMPHI-B", name: "Amphithéâtre Al-Khawarizmi", nameEn: "Al-Khawarizmi Amphitheater", nameAr: "مدرج الخوارزمي", type: "AMPHITHEATER", bIdx: 0, fIdx: 0, normalCap: 140, maxCap: 170, facilities: ["projector", "sound_system", "ac", "wifi"], wheelchair: true, freeUse: false, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 260, year: 2004, value: 38000000, externalRentEligible: true },
    { code: "AMPHI-C", name: "Amphithéâtre Mécanique", nameEn: "Mechanics Amphitheater", nameAr: "مدرج الميكانيك", type: "AMPHITHEATER", bIdx: 0, fIdx: 0, normalCap: 120, maxCap: 150, facilities: ["projector", "sound_system", "wifi"], wheelchair: true, freeUse: false, unitId: unitMeca.id, staffId: atsMecaUser.id, status: "AVAILABLE", condition: "FAIR", areaSqm: 240, year: 2004, value: 32000000 },
    { code: "A1-101", name: "Salle TD A1-101", nameEn: "TD Room A1-101", nameAr: "قاعة الأعمال الموجهة A1-101", type: "TD_TP", bIdx: 0, fIdx: 1, normalCap: 40, maxCap: 48, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: true, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 68, year: 2004, value: 8500000 },
    { code: "A1-102", name: "Salle TD A1-102", nameEn: "TD Room A1-102", nameAr: "قاعة الأعمال الموجهة A1-102", type: "TD_TP", bIdx: 0, fIdx: 1, normalCap: 40, maxCap: 46, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: true, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 66, year: 2004, value: 8200000 },
    { code: "A1-103", name: "Salle TD A1-103", nameEn: "TD Room A1-103", nameAr: "قاعة الأعمال الموجهة A1-103", type: "TD_TP", bIdx: 0, fIdx: 1, normalCap: 42, maxCap: 50, facilities: ["projector", "whiteboard", "wifi"], wheelchair: false, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 70, year: 2004, value: 8600000 },
    { code: "A1-104", name: "Salle TD A1-104", nameEn: "TD Room A1-104", nameAr: "قاعة الأعمال الموجهة A1-104", type: "TD_TP", bIdx: 0, fIdx: 1, normalCap: 40, maxCap: 45, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: true, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 65, year: 2019, value: 9100000 },
    { code: "A1-105", name: "Salle TD A1-105", nameEn: "TD Room A1-105", nameAr: "قاعة الأعمال الموجهة A1-105", type: "TD_TP", bIdx: 0, fIdx: 1, normalCap: 32, maxCap: 38, facilities: ["whiteboard", "wifi"], wheelchair: false, freeUse: true, unitId: unitMeca.id, staffId: atsMecaUser.id, status: "AVAILABLE", condition: "FAIR", areaSqm: 54, year: null, value: 6800000 },
    { code: "A2-201", name: "Salle TD A2-201", nameEn: "TD Room A2-201", nameAr: "قاعة الأعمال الموجهة A2-201", type: "TD_TP", bIdx: 0, fIdx: 2, normalCap: 40, maxCap: 48, facilities: ["projector", "whiteboard", "wifi"], wheelchair: false, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 68, year: 2004, value: 8400000 },
    { code: "A2-202", name: "Salle TD A2-202", nameEn: "TD Room A2-202", nameAr: "قاعة الأعمال الموجهة A2-202", type: "TD_TP", bIdx: 0, fIdx: 2, normalCap: 35, maxCap: 40, facilities: ["projector", "whiteboard", "wifi"], wheelchair: false, freeUse: true, unitId: unitMeca.id, staffId: atsMecaUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 60, year: 2004, value: 7500000 },
    { code: "A2-203", name: "Salle TD A2-203", nameEn: "TD Room A2-203", nameAr: "قاعة الأعمال الموجهة A2-203", type: "TD_TP", bIdx: 0, fIdx: 2, normalCap: 30, maxCap: 36, facilities: ["whiteboard", "ac", "wifi"], wheelchair: false, freeUse: true, unitId: unitMeca.id, staffId: atsMecaUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 52, year: 2004, value: 6900000 },
    { code: "A2-204", name: "Salle TD A2-204", nameEn: "TD Room A2-204", nameAr: "قاعة الأعمال الموجهة A2-204", type: "TD_TP", bIdx: 0, fIdx: 2, normalCap: 45, maxCap: 55, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: false, freeUse: false, unitId: unitMeca.id, staffId: atsMecaUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 74, year: 2004, value: 9200000 },
    { code: "A2-205", name: "Salle Réunion Dép. Info", nameEn: "CS Dept Meeting Room", nameAr: "قاعة اجتماعات قسم الإعلام الآلي", type: "MEETING_ROOM", bIdx: 0, fIdx: 2, normalCap: 18, maxCap: 24, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: false, freeUse: false, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 42, year: 2020, value: 6200000 },
    { code: "A2-206", name: "Salle Réunion Dép. Méca", nameEn: "Mech Dept Meeting Room", nameAr: "قاعة اجتماعات قسم الميكانيك", type: "MEETING_ROOM", bIdx: 0, fIdx: 2, normalCap: 16, maxCap: 20, facilities: ["projector", "whiteboard", "wifi"], wheelchair: false, freeUse: false, unitId: unitMeca.id, staffId: atsMecaUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 38, year: 2010, value: 5400000 },

    // Building B (14 rooms — includes 1 room in MAINTENANCE: B2-104)
    { code: "B1-101", name: "Salle TP Réseaux", nameEn: "Networks Lab B1-101", nameAr: "مخبر الشبكات B1-101", type: "TEACHING_LAB", bIdx: 1, fIdx: 0, normalCap: 26, maxCap: 30, facilities: ["projector", "computers", "ac", "wifi"], wheelchair: true, freeUse: false, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 72, year: 2012, value: 14000000 },
    { code: "B1-102", name: "Salle TP Systèmes", nameEn: "Systems Lab B1-102", nameAr: "مخبر الأنظمة B1-102", type: "TEACHING_LAB", bIdx: 1, fIdx: 0, normalCap: 26, maxCap: 30, facilities: ["projector", "computers", "ac", "wifi"], wheelchair: true, freeUse: false, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 72, year: 2012, value: 13500000 },
    { code: "B1-103", name: "Salle TP Génie Logiciel", nameEn: "Software Eng Lab B1-103", nameAr: "مخبر هندسة البرمجيات B1-103", type: "TEACHING_LAB", bIdx: 1, fIdx: 0, normalCap: 30, maxCap: 34, facilities: ["projector", "computers", "whiteboard", "wifi"], wheelchair: true, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 76, year: 2012, value: 14500000 },
    { code: "B1-104", name: "Salle TP Bases de Données", nameEn: "Databases Lab B1-104", nameAr: "مخبر قواعد البيانات B1-104", type: "TEACHING_LAB", bIdx: 1, fIdx: 0, normalCap: 24, maxCap: 28, facilities: ["projector", "computers", "wifi"], wheelchair: true, freeUse: false, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 68, year: 2012, value: 12800000 },
    { code: "B1-201", name: "Salle TD Multimédia", nameEn: "Multimedia TD Room B1-201", nameAr: "قاعة الوسائط المتعددة B1-201", type: "TD_TP", bIdx: 1, fIdx: 1, normalCap: 42, maxCap: 50, facilities: ["projector", "whiteboard", "ac", "sound_system", "wifi"], wheelchair: true, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 78, year: 2015, value: 11200000 },
    { code: "B1-202", name: "Salle TD Algorithmique", nameEn: "Algorithms TD Room B1-202", nameAr: "قاعة الخوارزميات B1-202", type: "TD_TP", bIdx: 1, fIdx: 1, normalCap: 40, maxCap: 46, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: true, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 72, year: 2012, value: 9800000 },
    { code: "B1-203", name: "Salle TD Compilation", nameEn: "Compilers TD Room B1-203", nameAr: "قاعة المترجمات B1-203", type: "TD_TP", bIdx: 1, fIdx: 1, normalCap: 35, maxCap: 40, facilities: ["projector", "whiteboard", "wifi"], wheelchair: false, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 64, year: 2012, value: 8700000 },
    { code: "B1-204", name: "Salle Projet & IA B1-204", nameEn: "Project & AI Room B1-204", nameAr: "قاعة المشاريع والذكاء الاصطناعي B1-204", type: "TEACHING_LAB", bIdx: 1, fIdx: 1, normalCap: 20, maxCap: 24, facilities: ["projector", "computers", "ac", "lab_benches", "wifi"], wheelchair: true, freeUse: false, unitId: null, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 64, year: 2021, value: 18500000 },
    { code: "B2-101", name: "Labo Recherche IA 2", nameEn: "AI Research Lab 2", nameAr: "مخبر أبحاث الذكاء الاصطناعي 2", type: "TEACHING_LAB", bIdx: 1, fIdx: 2, normalCap: 18, maxCap: 22, facilities: ["projector", "computers", "ac", "wifi"], wheelchair: false, freeUse: false, unitId: unitLabIa.id, staffId: labDirectorUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 58, year: 2021, value: 16200000 },
    { code: "B2-102", name: "Labo Mécanique des Fluides", nameEn: "Fluid Mechanics Lab", nameAr: "مخبر ميكانيك الموائع", type: "TEACHING_LAB", bIdx: 1, fIdx: 2, normalCap: 24, maxCap: 28, facilities: ["lab_benches", "whiteboard", "wifi"], wheelchair: false, freeUse: false, unitId: unitMeca.id, staffId: atsMecaUser.id, status: "AVAILABLE", condition: "FAIR", areaSqm: 80, year: 2012, value: 15000000 },
    { code: "B2-103", name: "Labo Électronique & Capteurs", nameEn: "Electronics & Sensors Lab", nameAr: "مخبر الإلكترونيك والحساسات", type: "TEACHING_LAB", bIdx: 1, fIdx: 2, normalCap: 22, maxCap: 26, facilities: ["lab_benches", "projector", "whiteboard", "wifi"], wheelchair: false, freeUse: false, unitId: unitMeca.id, staffId: atsMecaUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 70, year: 2014, value: 13900000 },
    { code: "B2-104", name: "Salle TP Cloud & HPC (Travaux)", nameEn: "Cloud & HPC Lab (Maintenance)", nameAr: "مخبر الحوسبة السحابية (صيانة)", type: "TEACHING_LAB", bIdx: 1, fIdx: 2, normalCap: 28, maxCap: 32, facilities: ["projector", "computers", "ac", "wifi"], wheelchair: false, freeUse: false, unitId: unitInfo.id, staffId: atsUser.id, status: "MAINTENANCE", condition: "POOR", areaSqm: 74, year: 2012, value: 12000000 },
    { code: "B2-105", name: "Salle Visio Labo IA", nameEn: "AI Lab Videoconf Room", nameAr: "قاعة المحاضرات المرئية لمخبر الذكاء", type: "VIDEOCONFERENCE", bIdx: 1, fIdx: 2, normalCap: 24, maxCap: 30, facilities: ["projector", "videoconf", "sound_system", "ac", "wifi"], wheelchair: false, freeUse: false, unitId: unitLabIa.id, staffId: labDirectorUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 56, year: 2022, value: 15800000 },
    { code: "B2-106", name: "Salle Co-Working Étudiants", nameEn: "Student Co-Working Room", nameAr: "فضاء العمل التشاركي للطلبة", type: "TD_TP", bIdx: 1, fIdx: 2, normalCap: 36, maxCap: 44, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: false, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 72, year: 2020, value: 9900000 },

    // Building C (12 rooms — includes 1 room in MAINTENANCE: C1-102, and unallocated faculty pool rooms)
    { code: "C0-AUD", name: "Grand Auditorium Conférences", nameEn: "Main Conference Auditorium", nameAr: "قاعة المحاضرات الكبرى", type: "AMPHITHEATER", bIdx: 2, fIdx: 0, normalCap: 250, maxCap: 300, facilities: ["projector", "sound_system", "videoconf", "ac", "wifi"], wheelchair: true, freeUse: false, unitId: null, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 410, year: 2018, value: 65000000, externalRentEligible: true },
    { code: "C0-VISIO1", name: "Salle Visioconférence Centrale", nameEn: "Central Videoconference Room", nameAr: "قاعة التحاضر عن بعد المركزية", type: "VIDEOCONFERENCE", bIdx: 2, fIdx: 0, normalCap: 45, maxCap: 55, facilities: ["projector", "videoconf", "sound_system", "ac", "wifi"], wheelchair: true, freeUse: false, unitId: null, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 92, year: 2018, value: 21000000, externalRentEligible: true },
    { code: "C0-VISIO2", name: "Salle Visioconférence Bilingue", nameEn: "Bilingual Videoconference Room", nameAr: "قاعة التحاضر عن بعد الثنائية", type: "VIDEOCONFERENCE", bIdx: 2, fIdx: 0, normalCap: 30, maxCap: 36, facilities: ["projector", "videoconf", "sound_system", "ac", "wifi"], wheelchair: true, freeUse: false, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 68, year: 2018, value: 16500000 },
    { code: "C0-SPORT1", name: "Gymnase Polyvalent", nameEn: "Multi-Sport Hall", nameAr: "القاعة الرياضية متعددة التخصصات", type: "SPORTS_SPACE", bIdx: 2, fIdx: 0, normalCap: 80, maxCap: 120, facilities: ["sound_system", "wifi"], wheelchair: true, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 620, year: 2018, value: 52000000, externalRentEligible: true },
    { code: "C0-SPORT2", name: "Salle Arts Martiaux & Fitness", nameEn: "Fitness & Martial Arts Studio", nameAr: "قاعة اللياقة والفنون القتالية", type: "SPORTS_SPACE", bIdx: 2, fIdx: 0, normalCap: 35, maxCap: 45, facilities: ["sound_system", "ac", "wifi"], wheelchair: true, freeUse: true, unitId: unitMeca.id, staffId: atsMecaUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 190, year: 2019, value: 19000000 },
    { code: "C1-101", name: "Salle Séminaires C1-101", nameEn: "Seminar Room C1-101", nameAr: "قاعة الندوات C1-101", type: "TD_TP", bIdx: 2, fIdx: 1, normalCap: 40, maxCap: 50, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: true, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 76, year: 2018, value: 10500000, externalRentEligible: true },
    { code: "C1-102", name: "Salle Séminaires C1-102 (Clim)", nameEn: "Seminar Room C1-102 (HVAC)", nameAr: "قاعة الندوات C1-102 (صيانة)", type: "TD_TP", bIdx: 2, fIdx: 1, normalCap: 40, maxCap: 48, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: true, freeUse: false, unitId: unitMeca.id, staffId: atsUser.id, status: "MAINTENANCE", condition: "FAIR", areaSqm: 74, year: 2018, value: 9800000, externalRentEligible: true },
    { code: "C1-103", name: "Salle Soutenances Master", nameEn: "Master Defense Room", nameAr: "قاعة مناقشة مذكرات الماستر", type: "MEETING_ROOM", bIdx: 2, fIdx: 1, normalCap: 25, maxCap: 32, facilities: ["projector", "whiteboard", "ac", "sound_system", "wifi"], wheelchair: true, freeUse: false, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 58, year: 2018, value: 9200000 },
    { code: "C1-104", name: "Salle Soutenances Doctorat", nameEn: "PhD Defense Room", nameAr: "قاعة مناقشة أطروحات الدكتوراه", type: "MEETING_ROOM", bIdx: 2, fIdx: 1, normalCap: 35, maxCap: 44, facilities: ["projector", "videoconf", "sound_system", "ac", "wifi"], wheelchair: true, freeUse: false, unitId: null, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 78, year: 2018, value: 14500000 },
    { code: "C1-201", name: "Salle Réunion Conseil Faculté", nameEn: "Faculty Council Meeting Room", nameAr: "قاعة اجتماعات مجلس الكلية", type: "MEETING_ROOM", bIdx: 2, fIdx: 2, normalCap: 30, maxCap: 38, facilities: ["projector", "videoconf", "ac", "whiteboard", "wifi"], wheelchair: false, freeUse: false, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 72, year: 2018, value: 13000000 },
    { code: "C1-202", name: "Salle Commission Pédagogique", nameEn: "Pedagogical Committee Room", nameAr: "قاعة اللجنة البيداغوجية", type: "MEETING_ROOM", bIdx: 2, fIdx: 2, normalCap: 20, maxCap: 26, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: false, freeUse: false, unitId: null, staffId: atsUser.id, status: "AVAILABLE", condition: null, areaSqm: 48, year: 2018, value: null },
    { code: "C1-203", name: "Espace Incubateur & Clubs", nameEn: "Campus Incubator & Clubs Space", nameAr: "فضاء الحاضنة والنوادي العلمية", type: "MEETING_ROOM", bIdx: 2, fIdx: 2, normalCap: 40, maxCap: 50, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: false, freeUse: true, unitId: unitInfo.id, staffId: atsUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 85, year: 2022, value: 12500000 },

    // Building D (Faculty B — Sciences: 4 rooms)
    { code: "D1-101", name: "Salle TD Mathématiques D1-101", nameEn: "Math TD Room D1-101", nameAr: "قاعة الرياضيات D1-101", type: "TD_TP", bIdx: 3, fIdx: 1, normalCap: 40, maxCap: 48, facilities: ["projector", "whiteboard", "ac", "wifi"], wheelchair: true, freeUse: true, unitId: unitMath.id, staffId: atsBUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 68, year: 2015, value: 9400000 },
    { code: "D1-102", name: "Salle Réunion Dép. Math", nameEn: "Math Dept Meeting Room D1-102", nameAr: "قاعة اجتماعات قسم الرياضيات D1-102", type: "MEETING_ROOM", bIdx: 3, fIdx: 1, normalCap: 20, maxCap: 25, facilities: ["projector", "whiteboard", "wifi"], wheelchair: true, freeUse: false, unitId: unitMath.id, staffId: atsBUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 44, year: 2015, value: 6500000 },
    { code: "D1-103", name: "Labo Physique Optique D1-103", nameEn: "Optics Physics Lab D1-103", nameAr: "مخبر الفيزياء البصرية D1-103", type: "TEACHING_LAB", bIdx: 3, fIdx: 1, normalCap: 24, maxCap: 28, facilities: ["lab_benches", "projector", "whiteboard", "wifi"], wheelchair: false, freeUse: false, unitId: unitPhys.id, staffId: atsBUser.id, status: "AVAILABLE", condition: "GOOD", areaSqm: 70, year: 2015, value: 13200000 },
    { code: "D2-201", name: "Amphi Sciences D2-201", nameEn: "Sciences Lecture Hall D2-201", nameAr: "مدرج العلوم D2-201", type: "AMPHITHEATER", bIdx: 3, fIdx: 2, normalCap: 150, maxCap: 180, facilities: ["projector", "sound_system", "ac", "wifi"], wheelchair: true, freeUse: false, unitId: null, staffId: atsBUser.id, status: "AVAILABLE", condition: "EXCELLENT", areaSqm: 280, year: 2015, value: 36000000, externalRentEligible: true },
  ];

  if (blueprints.length !== 44) {
    throw new Error(`Expected 44 rooms, got ${blueprints.length}`);
  }

  const rooms = [];
  for (const bp of blueprints) {
    const b = buildings[bp.bIdx];
    const fl = b.floors[bp.fIdx];
    const room = await prisma.room.create({
      data: {
        code: bp.code,
        name: bp.name,
        nameEn: bp.nameEn,
        nameAr: bp.nameAr,
        type: bp.type,
        facultyId: b.facultyId,
        buildingId: b.id,
        blockId: fl.blockId,
        floorId: fl.id,
        normalCapacity: bp.normalCap,
        maxCapacity: bp.maxCap,
        facilities: bp.facilities,
        wheelchairAccess: bp.wheelchair,
        freeUseEligible: bp.freeUse,
        responsibleUnitId: bp.unitId,
        responsibleStaffId: bp.staffId,
        status: bp.status,
        areaSqm: bp.areaSqm,
        constructionYear: bp.year,
        condition: bp.condition,
        estimatedValue: bp.value,
        externalRentEligible: bp.externalRentEligible ?? false,
      },
    });
    rooms.push(room);

    // Seed per-room opening schedule: Sun-Thu 08:00-16:00 default, extended 08:00-18:00 on AMPHI-A / C0-AUD / C0-SPORT1
    const closeTime = ["AMPHI-A", "C0-AUD", "C0-SPORT1"].includes(bp.code) ? "18:00" : "16:00";
    await prisma.roomOpeningSchedule.createMany({
      data: [0, 1, 2, 3, 4].map((dayOfWeek) => ({
        roomId: room.id,
        dayOfWeek,
        openTime: "08:00",
        closeTime,
        isClosed: false,
      })),
    });

    // Explicitly permit evening (16:00-20:00) & Saturday (09:00-17:00) external-rental windows ONLY on eligible rooms
    if (bp.externalRentEligible) {
      await prisma.externalRentalWindow.createMany({
        data: [
          ...[0, 1, 2, 3, 4].map((dayOfWeek) => ({
            roomId: room.id,
            dayOfWeek,
            startTime: closeTime,
            endTime: "20:00",
            isEnabled: true,
          })),
          {
            roomId: room.id,
            dayOfWeek: 6, // Saturday
            startTime: "09:00",
            endTime: "17:00",
            isEnabled: true,
          },
        ],
      });
    }
  }

  // Dated schedule closure exception (demo national/campus holiday far ahead so current demo reservations remain unaffected)
  await prisma.roomScheduleException.create({
    data: {
      facultyId: faculty.id,
      date: algiersDateStr(15),
      isClosed: true,
      reason: "Journée Portes Ouvertes Campus — Suspension cours réguliers",
    },
  });

  // 7. Seed 10 Maintenance Tickets across all states
  const roomByCode = new Map(rooms.map((r) => [r.code, r]));
  const b2104 = roomByCode.get("B2-104")!;
  const c1102 = roomByCode.get("C1-102")!;
  const todayStr = algiersDateStr(0);
  const tomorrowStr = algiersDateStr(1);

  const ticketSpecs: Array<{
    num: string;
    roomCode: string;
    reporterId: string;
    desc: string;
    interventionType: MaintenanceInterventionType;
    category: TicketCategory;
    urgency: UrgencyLevel;
    status: MaintenanceStatus;
    progress: number;
    schedStart?: Date;
    schedEnd?: Date;
    providerType?: "INTERNAL" | "EXTERNAL";
    providerName?: string;
    quote?: number;
    actual?: number;
    r7?: "PENDING" | "APPROVED" | "REJECTED";
  }> = [
    { num: "TCK-2026-0001", roomCode: "B2-104", reporterId: teacherUser.id, desc: "Panne tableau électrique principal & climatisation serveur", interventionType: "CORRECTIVE", category: "SAFETY", urgency: "CRITICAL", status: "IN_PROGRESS", progress: 65, schedStart: new Date(`${algiersDateStr(-1)}T08:00:00+01:00`), schedEnd: new Date(`${algiersDateStr(2)}T18:00:00+01:00`), providerType: "EXTERNAL", providerName: "ElectroPro Annaba", quote: 145000, r7: "APPROVED" },
    { num: "TCK-2026-0002", roomCode: "C1-102", reporterId: studentUser.id, desc: "Climatiseur central bruyant et fuite condensat", interventionType: "CORRECTIVE", category: "HVAC", urgency: "HIGH", status: "IN_PROGRESS", progress: 45, schedStart: new Date(`${todayStr}T08:00:00+01:00`), schedEnd: new Date(`${algiersDateStr(1)}T17:00:00+01:00`), providerType: "EXTERNAL", providerName: "ClimTech Algérie", quote: 68000, r7: "APPROVED" },
    { num: "TCK-2026-0003", roomCode: "AMPHI-A", reporterId: teacherUser.id, desc: "Lampe vidéoprojecteur faible — remplacement préventif", interventionType: "PREVENTIVE", category: "EQUIPMENT", urgency: "MEDIUM", status: "REPORTED", progress: 0 },
    { num: "TCK-2026-0004", roomCode: "A1-105", reporterId: teacherMecaUser.id, desc: "Serrure issue de secours & rampe PMR à sécuriser", interventionType: "CORRECTIVE", category: "ACCESSIBILITY", urgency: "HIGH", status: "REPORTED", progress: 0 },
    { num: "TCK-2026-0005", roomCode: "B1-102", reporterId: studentUser.id, desc: "3 prises réseau murales non alimentées rangée B", interventionType: "CORRECTIVE", category: "IT_NETWORK", urgency: "MEDIUM", status: "SCHEDULED", progress: 25, schedStart: new Date(`${algiersDateStr(3)}T09:00:00+01:00`), schedEnd: new Date(`${algiersDateStr(3)}T12:00:00+01:00`), providerType: "INTERNAL", providerName: "Équipe Réseau ATS", quote: 12000, r7: "PENDING" },
    { num: "TCK-2026-0006", roomCode: "C0-SPORT1", reporterId: studentUser.id, desc: "Projecteur LED tribune Nord clignotant", interventionType: "CORRECTIVE", category: "ELECTRICAL", urgency: "LOW", status: "SCHEDULED", progress: 20, schedStart: new Date(`${algiersDateStr(4)}T14:00:00+01:00`), schedEnd: new Date(`${algiersDateStr(4)}T17:00:00+01:00`), providerType: "INTERNAL", providerName: "Équipe Électricité ATS", quote: 18500, r7: "APPROVED" },
    { num: "TCK-2026-0007", roomCode: "B1-204", reporterId: labDirectorUser.id, desc: "Onduleur rack GPU — calibration préventive annuelle", interventionType: "PREVENTIVE", category: "ELECTRICAL", urgency: "HIGH", status: "ACCEPTED", progress: 100, schedStart: new Date(`${algiersDateStr(-3)}T09:00:00+01:00`), schedEnd: new Date(`${algiersDateStr(-3)}T13:00:00+01:00`), providerType: "EXTERNAL", providerName: "DataPower DZ", quote: 92000, actual: 89000, r7: "APPROVED" },
    { num: "TCK-2026-0008", roomCode: "AMPHI-B", reporterId: teacherUser.id, desc: "Micro sans fil amphithéâtre grésille", interventionType: "CORRECTIVE", category: "EQUIPMENT", urgency: "MEDIUM", status: "CLOSED", progress: 100, schedStart: new Date(`${algiersDateStr(-6)}T08:30:00+01:00`), schedEnd: new Date(`${algiersDateStr(-6)}T10:30:00+01:00`), providerType: "INTERNAL", providerName: "Atelier Audio ATS", quote: 15000, actual: 14200, r7: "APPROVED" },
    { num: "TCK-2026-0009", roomCode: "A2-204", reporterId: teacherMecaUser.id, desc: "Store occultant fenêtre est détaché (facture fournisseur en attente)", interventionType: "CORRECTIVE", category: "STRUCTURAL", urgency: "LOW", status: "CLOSED", progress: 100, schedStart: new Date(`${algiersDateStr(-5)}T13:00:00+01:00`), schedEnd: new Date(`${algiersDateStr(-5)}T15:00:00+01:00`), providerType: "INTERNAL", providerName: "Menuiserie Campus", quote: 8000, r7: "APPROVED" },
    { num: "TCK-2026-0010", roomCode: "C0-VISIO1", reporterId: facultyUser.id, desc: "Maintenance préventive codec visioconférence & firmware", interventionType: "PREVENTIVE", category: "IT_NETWORK", urgency: "MEDIUM", status: "CLOSED", progress: 100, schedStart: new Date(`${algiersDateStr(-4)}T10:00:00+01:00`), schedEnd: new Date(`${algiersDateStr(-4)}T12:00:00+01:00`), providerType: "EXTERNAL", providerName: "VisioNet Pro", quote: 32000, actual: 32000, r7: "APPROVED" },
  ];

  for (const ts of ticketSpecs) {
    const r = roomByCode.get(ts.roomCode)!;
    const finalizedAt = ts.schedEnd ?? new Date();
    const ticket = await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: ts.num,
        roomId: r.id,
        reporterId: ts.reporterId,
        description: ts.desc,
        interventionType: ts.interventionType,
        category: ts.category,
        urgency: ts.urgency,
        status: ts.status,
        progressPercent: ts.progress,
        scheduledStart: ts.schedStart ?? null,
        scheduledEnd: ts.schedEnd ?? null,
        providerType: ts.providerType ?? null,
        providerName: ts.providerName ?? null,
        quoteAmount: ts.quote ?? null,
        actualCost: ts.actual ?? null,
        r7Decision: ts.r7 ?? "PENDING",
        r7DecidedAt: ts.r7 && ts.r7 !== "PENDING" ? finalizedAt : null,
        r7DecidedById: ts.r7 && ts.r7 !== "PENDING" ? atsUser.id : null,
        acceptedById: ts.status === "ACCEPTED" || ts.status === "CLOSED" ? atsUser.id : null,
        acceptedAt: ts.status === "ACCEPTED" || ts.status === "CLOSED" ? finalizedAt : null,
        closedById: ts.status === "CLOSED" ? atsUser.id : null,
        closedAt: ts.status === "CLOSED" ? finalizedAt : null,
      },
    });
    await prisma.maintenanceTimeline.create({
      data: {
        ticketId: ticket.id,
        actorId: ts.reporterId,
        status: "REPORTED",
        progressPercent: 0,
        note: "Signalement initial",
      },
    });
    if (ts.status !== "REPORTED") {
      await prisma.maintenanceTimeline.create({
        data: {
          ticketId: ticket.id,
          actorId: atsUser.id,
          status: ts.status,
          progressPercent: ts.progress,
          note: `Mise à jour statut → ${ts.status}`,
        },
      });
    }
  }

  // 8. Seed 150 Reservations across 2 weeks (days -4 .. +9)
  // Keep tomorrow (day +1) 09:00-11:00 FREE on A1-101, A1-102, A1-103, A1-104 for Demo #1 & #2!
  // Seed a CONFIRMED MEETING on C1-201 tomorrow (day +1) 10:00-12:00 by teacherMecaUser for Demo #3 (Arbitration)!
  // Also seed an active booking RIGHT NOW on AMPHI-A (for live QR verify demo if tested today!)
  const reservationsToCreate: Array<{
    roomId: string;
    requesterId: string;
    startTime: Date;
    endTime: Date;
    purpose: string;
    usageType: UsageType;
    headcount: number;
    requiredEquipment: string[];
    status: ReservationStatus;
    sourceSystem: string;
  }> = [];

  // Special Demo #3 Anchor: Tomorrow 10:00-12:00 CONFIRMED MEETING in C1-201 by Mech teacher
  const c1201 = roomByCode.get("C1-201")!;
  reservationsToCreate.push({
    roomId: c1201.id,
    requesterId: teacherMecaUser.id,
    startTime: new Date(`${tomorrowStr}T10:00:00+01:00`),
    endTime: new Date(`${tomorrowStr}T12:00:00+01:00`),
    purpose: "Réunion Commission Pédagogique Mécanique",
    usageType: "MEETING",
    headcount: 18,
    requiredEquipment: ["projector"],
    status: "CONFIRMED",
    sourceSystem: "WEB",
  });

  // Track occupied intervals per room to guarantee zero overlaps on CONFIRMED reservations
  const occupiedByRoom = new Map<string, Array<{ s: number; e: number }>>();
  const markOccupied = (roomId: string, s: Date, e: Date) => {
    const arr = occupiedByRoom.get(roomId) || [];
    arr.push({ s: s.getTime(), e: e.getTime() });
    occupiedByRoom.set(roomId, arr);
  };
  const hasConflict = (roomId: string, s: Date, e: Date) => {
    if (roomId === b2104.id || roomId === c1102.id) return true;
    const arr = occupiedByRoom.get(roomId) || [];
    return arr.some((x) => x.s < e.getTime() && x.e > s.getTime());
  };

  markOccupied(
    c1201.id,
    new Date(`${tomorrowStr}T10:00:00+01:00`),
    new Date(`${tomorrowStr}T12:00:00+01:00`)
  );

  // Also add an active slot RIGHT NOW on A2-205 so QR pass demo can be tested at current hour
  const now = new Date();
  const nowHour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Algiers", hour: "2-digit", hour12: false }).format(now)
  );
  if (nowHour >= 8 && nowHour <= 19) {
    const a2205 = roomByCode.get("A2-205")!;
    const activeStart = new Date(`${todayStr}T${String(nowHour).padStart(2, "0")}:00:00+01:00`);
    const activeEnd = new Date(`${todayStr}T${String(Math.min(21, nowHour + 2)).padStart(2, "0")}:00:00+01:00`);
    reservationsToCreate.push({
      roomId: a2205.id,
      requesterId: teacherUser.id,
      startTime: activeStart,
      endTime: activeEnd,
      purpose: "Séance Tutorat L3 (Créneau Actif QR)",
      usageType: "REGULAR_CLASS",
      headcount: 15,
      requiredEquipment: ["projector"],
      status: "CONFIRMED",
      sourceSystem: "WEB",
    });
    markOccupied(a2205.id, activeStart, activeEnd);
  }

  const timeSlots = [
    ["08:00", "10:00"],
    ["10:00", "12:00"],
    ["12:30", "14:00"],
    ["14:00", "16:00"],
    ["16:00", "18:00"],
  ];

  const demoProtectedTomorrow = new Set(["A1-101", "A1-102", "A1-103", "A1-104", "B1-201", "B1-202"]);
  const availableRooms = rooms.filter((r) => r.status === "AVAILABLE" && r.responsibleUnitId !== null);

  const purposesByUsage: Record<UsageType, string[]> = {
    REGULAR_CLASS: ["Cours Algorithmique", "TD Systèmes d'Exploitation", "TP Bases de Données", "Cours Résistance des Matériaux", "TD Analyse Numérique"],
    EXAM: ["Examen Partiel S1", "Contrôle Continu L2", "Examen Rattrapage M1"],
    EVENT: ["Séminaire IA & Robotique", "Journée Scientifique Doctorants", "Colloque Génie Civil"],
    MEETING: ["Réunion Équipe Pédagogique", "Comité Scientifique", "Point Projet Fin d'Études"],
    FREE_USE: ["Révision Groupe Étudiant", "Atelier Club Scientifique", "Entraînement Tournoi Inter-Facultés"],
    EXTERNAL_RENTAL: ["Convention Formation Entreprise Externe", "Concours Partenaire National", "Symposium Externe"],
  };

  const usagesCycle: UsageType[] = ["REGULAR_CLASS", "REGULAR_CLASS", "REGULAR_CLASS", "MEETING", "EVENT", "FREE_USE", "EXAM"];

  let idx = 0;
  for (let dayOffset = -4; dayOffset <= 9 && reservationsToCreate.length < 150; dayOffset++) {
    const dStr = algiersDateStr(dayOffset);
    for (const room of availableRooms) {
      if (reservationsToCreate.length >= 150) break;
      for (let sIdx = 0; sIdx < timeSlots.length && reservationsToCreate.length < 150; sIdx++) {
        // Skip some slots deterministically to spread 150 bookings realistically across 14 days
        if ((idx + sIdx) % 3 !== 0) {
          idx++;
          continue;
        }
        const [st, en] = timeSlots[sIdx];
        // Protect tomorrow 08:00-12:00 on our 40-person projector demo rooms so Demo #1 & #2 always have 3+ alternatives!
        if (dayOffset === 1 && demoProtectedTomorrow.has(room.code) && (st === "08:00" || st === "10:00")) {
          idx++;
          continue;
        }

        const startTime = new Date(`${dStr}T${st}:00+01:00`);
        const endTime = new Date(`${dStr}T${en}:00+01:00`);
        if (hasConflict(room.id, startTime, endTime)) {
          idx++;
          continue;
        }

        let usage = usagesCycle[idx % usagesCycle.length];
        if (usage === "FREE_USE" && !room.freeUseEligible) {
          usage = "REGULAR_CLASS";
        }
        const requester =
          usage === "FREE_USE"
            ? studentUser
            : idx % 4 === 0
              ? teacherMecaUser
              : idx % 5 === 0
                ? labDirectorUser
                : teacherUser;

        const status: ReservationStatus =
          idx % 12 === 11
            ? "REQUESTED"
            : idx % 17 === 16
              ? "REFUSED"
              : idx % 23 === 22
                ? "CANCELLED"
                : "CONFIRMED";

        const headcount = Math.max(5, Math.min(room.normalCapacity, Math.floor(room.maxCapacity * 0.7)));
        const reqEq = room.facilities.includes("projector") ? ["projector"] : [];
        const list = purposesByUsage[usage];
        const purpose = `${list[idx % list.length]} — ${room.code}`;
        const sourceSystem = usage === "EVENT" ? "R6" : usage === "REGULAR_CLASS" && idx % 2 === 0 ? "R2" : "WEB";

        reservationsToCreate.push({
          roomId: room.id,
          requesterId: requester.id,
          startTime,
          endTime,
          purpose,
          usageType: usage,
          headcount,
          requiredEquipment: reqEq,
          status,
          sourceSystem,
        });

        if (status === "CONFIRMED") {
          markOccupied(room.id, startTime, endTime);
        }
        idx++;
      }
    }
  }

  for (let i = 0; i < reservationsToCreate.length; i++) {
    const item = reservationsToCreate[i];
    const ref = `RES-2026-${String(i + 1).padStart(4, "0")}`;
    const created = await prisma.reservation.create({
      data: {
        referenceCode: ref,
        roomId: item.roomId,
        requesterId: item.requesterId,
        startTime: item.startTime,
        endTime: item.endTime,
        purpose: item.purpose,
        usageType: item.usageType,
        headcount: item.headcount,
        requiredEquipment: item.requiredEquipment,
        status: item.status,
        qrToken: item.status === "CONFIRMED" ? crypto.randomUUID() : null,
        sourceSystem: item.sourceSystem,
        decidedById: item.status !== "REQUESTED" ? deptHeadUser.id : null,
        decidedAt: item.status !== "REQUESTED" ? new Date() : null,
        decisionReason: item.status === "REFUSED" ? "Créneau réservé aux travaux dirigés prioritaires" : null,
      },
    });
    await prisma.reservationHistory.create({
      data: {
        reservationId: created.id,
        actorId: item.requesterId,
        action: item.status === "CONFIRMED" ? "SEEDED_CONFIRMED" : `SEEDED_${item.status}`,
        toStatus: item.status,
        note: `Données initiales (${item.sourceSystem})`,
      },
    });
  }

  // 9. Property Plans (M8) & Annual Condition Report
  const storageRoot = path.resolve(process.cwd(), process.env.STORAGE_DIR || "./storage");
  const plansDir = path.join(storageRoot, "plans");
  await fs.mkdir(plansDir, { recursive: true });
  const samplePdfPath = path.join(plansDir, "plan-batiment-a.pdf");
  const samplePdfContent = `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF`;
  await fs.writeFile(samplePdfPath, samplePdfContent, "utf8");

  await prisma.propertyPlan.create({
    data: {
      buildingId: buildings[0].id,
      title: "Plan Architectural RDC & R+1 — Bâtiment A",
      fileType: "PDF",
      fileName: "plan-batiment-a.pdf",
      storagePath: "plans/plan-batiment-a.pdf",
      fileSize: Buffer.byteLength(samplePdfContent),
      uploadedById: atsUser.id,
    },
  });

  const condReport = await prisma.conditionReport.create({
    data: {
      facultyId: faculty.id,
      year: 2026,
      title: "Rapport Annuel d'État du Patrimoine — Faculté SI 2026",
      summary: "Inspection complète des bâtiments A, B et C : étanchéité, CVC, réseaux électriques et sécurité incendie.",
      status: "PUBLISHED",
      totalBudget: 3450000,
      createdById: atsUser.id,
    },
  });

  await prisma.conditionFinding.createMany({
    data: [
      {
        reportId: condReport.id,
        buildingId: buildings[1].id,
        roomId: b2104.id,
        title: "Remplacement armoire électrique B2-104",
        description: "Disjoncteurs vétustes nécessitant mise aux normes NFC 15-100.",
        category: "SAFETY",
        isMajor: true,
        priority: "CRITICAL",
        estimatedBudget: 1200000,
      },
      {
        reportId: condReport.id,
        buildingId: buildings[0].id,
        roomId: roomByCode.get("A1-105")!.id,
        title: "Conformité accès PMR & issue de secours Aile A",
        description: "Rampe d'accès et barre anti-panique requises pour l'accessibilité PMR.",
        category: "ACCESSIBILITY",
        isMajor: true,
        priority: "HIGH",
        estimatedBudget: 620000,
      },
      {
        reportId: condReport.id,
        buildingId: buildings[2].id,
        roomId: c1102.id,
        title: "Réfection groupe froid CVC Bâtiment C",
        description: "Compresseur secondaire à remplacer avant la période estivale.",
        category: "MEP",
        isMajor: false,
        priority: "HIGH",
        estimatedBudget: 1450000,
      },
      {
        reportId: condReport.id,
        buildingId: buildings[0].id,
        title: "Étanchéité toiture terrasse Bâtiment A",
        description: "Reprise préventive des joints de dilatation.",
        category: "STRUCTURAL",
        isMajor: false,
        priority: "MEDIUM",
        estimatedBudget: 800000,
      },
    ],
  });

  // 10. Preventive Maintenance Contracts (M9)
  const contract1 = await prisma.maintenanceContract.create({
    data: {
      contractCode: "CTR-2026-CVC1",
      title: "Contrat Maintenance Préventive CVC & Climatisation",
      providerName: "ClimTech Algérie",
      providerContact: "contact@climtech-dz.local · +213 38 00 11 22",
      frequency: "QUARTERLY",
      annualCost: 960000,
      startDate: new Date("2026-01-01T00:00:00Z"),
      endDate: new Date("2026-12-31T23:59:59Z"),
      nextInspectionDate: new Date(Date.now() + 5 * 86400000), // Due in 5 days -> triggers reminder!
      reminderDaysBefore: 14,
      rooms: {
        create: [
          { roomId: roomByCode.get("AMPHI-A")!.id },
          { roomId: roomByCode.get("C0-AUD")!.id },
          { roomId: c1102.id },
        ],
      },
    },
  });

  await prisma.maintenanceContract.create({
    data: {
      contractCode: "CTR-2026-SEC2",
      title: "Contrôle Périodique Sécurité Incendie & Extincteurs",
      providerName: "SécuriCampus DZ",
      providerContact: "sav@securicampus.local",
      frequency: "BIANNUAL",
      annualCost: 540000,
      startDate: new Date("2026-01-01T00:00:00Z"),
      endDate: new Date("2026-12-31T23:59:59Z"),
      nextInspectionDate: new Date(Date.now() + 45 * 86400000),
      reminderDaysBefore: 14,
      rooms: {
        create: [
          { roomId: roomByCode.get("AMPHI-B")!.id },
          { roomId: roomByCode.get("B1-101")!.id },
        ],
      },
    },
  });

  await prisma.contractInspection.create({
    data: {
      contractId: contract1.id,
      roomId: roomByCode.get("AMPHI-A")!.id,
      inspectedAt: new Date(Date.now() - 2 * 86400000),
      inspectorName: "M. Sofiane Kaddour",
      outcome: "PASS",
      notes: "Nettoyage filtres et contrôle pression gaz réfrigérant OK.",
      cost: 45000,
    },
  });

  console.log(
    `[seed] Done! Seeded 2 faculties, 4 buildings, ${rooms.length} rooms, ${reservationsToCreate.length} reservations, ${ticketSpecs.length} tickets, 14 users.`
  );
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("seed.ts")) {
  runSeed()
    .catch((err) => {
      console.error("[seed] Error:", err);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
