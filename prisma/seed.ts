import crypto from "node:crypto";
import {
  AcademicCalendarType,
  AllocationStatus,
  MaintenanceInterventionType,
  MaintenanceStatus,
  OwnerScope,
  PrismaClient,
  ReservationStatus,
  RoomCondition,
  RoomStatus,
  RoomType,
  SemesterStatus,
  TicketCategory,
  UrgencyLevel,
  UsageDeclarationSource,
  UsageDeclarationStatus,
  UsageType,
} from "@prisma/client";
import bcrypt from "bcryptjs";
import ubmaRef from "./ubma-reference.json";
import { DEFAULT_TIMETABLE_SLOTS, getTeachingSlots } from "../src/lib/timetable-slots";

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

function algiersSlot(offsetDays: number, hhmm: string): Date {
  return new Date(`${algiersDateStr(offsetDays)}T${hhmm}:00+01:00`);
}

function examCap(normalCapacity: number): number {
  return Math.max(1, Math.floor(normalCapacity * 0.5));
}

export async function runSeed() {
  console.log("[seed] Resetting & seeding Patrex R13 v2.0 database...");

  if (process.env.NODE_ENV === "production" && process.env.ALLOW_PROD_SEED !== "true") {
    throw new Error("Refusing to run dev seed in production without ALLOW_PROD_SEED=true");
  }

  await prisma.$transaction([
    prisma.timetableSlotMigrationItem.deleteMany(),
    prisma.timetableSlot.deleteMany(),
    prisma.webhookDeliveryLog.deleteMany(),
    prisma.auditLog.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.calendarDerogation.deleteMany(),
    prisma.ramadanTimetableSlot.deleteMany(),
    prisma.academicCalendarEntry.deleteMany(),
    prisma.sharedAllocationSlot.deleteMany(),
    prisma.semesterRoomAllocation.deleteMany(),
    prisma.academicSemester.deleteMany(),
    prisma.inventoryMovement.deleteMany(),
    prisma.inventoryItem.deleteMany(),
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
    prisma.buildingOpeningSchedule.deleteMany(),
    prisma.roomTypeTariff.deleteMany(),
    prisma.room.deleteMany(),
    prisma.floor.deleteMany(),
    prisma.block.deleteMany(),
    prisma.building.deleteMany(),
    prisma.apiClient.deleteMany(),
    prisma.systemSettings.deleteMany(),
    prisma.departmentMembership.deleteMany(),
    prisma.user.deleteMany(),
    prisma.organizationalUnit.deleteMany(),
    prisma.faculty.deleteMany(),
    prisma.university.deleteMany(),
  ]);

  // 1. Fixed Timetable Grid Configuration (Africa/Algiers)
  await prisma.timetableSlot.createMany({
    data: DEFAULT_TIMETABLE_SLOTS.map((s) => ({
      id: s.id,
      slotOrder: s.slotOrder,
      code: s.code,
      label: s.label,
      startTime: s.startTime,
      endTime: s.endTime,
      isBreak: s.isBreak,
      isActive: s.isActive,
    })),
  });

  // 2. Verified University + 8 Official UBMA Faculties (from prisma/ubma-reference.json)
  const uni = await prisma.university.create({
    data: {
      code: ubmaRef.university.code,
      name: ubmaRef.university.name,
      nameEn: ubmaRef.university.nameEn,
      nameAr: ubmaRef.university.nameAr,
      city: ubmaRef.university.city,
    },
  });

  const facultyByCode = new Map<string, { id: string; code: string; name: string }>();
  for (const f of ubmaRef.faculties) {
    const created = await prisma.faculty.create({
      data: {
        universityId: uni.id,
        code: f.code,
        name: f.name,
        nameEn: f.nameEn,
        nameAr: f.nameAr,
      },
    });
    facultyByCode.set(created.code, created);
  }

  const facTec = facultyByCode.get("FAC-TEC")!;

  // 2. Organizational Units (FAC-TEC verified depts + services/lab + 1 dept per remaining faculty)
  const facTecSpec = ubmaRef.faculties.find((f) => f.code === "FAC-TEC")!;
  const unitByCode = new Map<string, { id: string; code: string; facultyId: string }>();

  for (const d of facTecSpec.departments || []) {
    const u = await prisma.organizationalUnit.create({
      data: {
        facultyId: facTec.id,
        code: d.code,
        name: d.name,
        nameEn: d.nameEn,
        nameAr: d.nameAr,
        type: "DEPARTMENT",
      },
    });
    unitByCode.set(u.code, u);
  }

  const extraUnitsData = [
    { facultyId: facTec.id, code: "FAC-TEC-ADMIN", name: "Décanat & SG — Faculté de Technologie", nameEn: "Dean & Faculty Admin — FAC-TEC", nameAr: "عمادة كلية التكنولوجيا", type: "FACULTY_ADMIN" as const },
    { facultyId: facTec.id, code: "SVC-PAT-TEC", name: "Service Patrimoine & Maintenance — FAC-TEC", nameEn: "Assets & Maintenance Service", nameAr: "مصلحة الممتلكات والصيانة", type: "SERVICE" as const },
    { facultyId: facTec.id, code: "LRI-INFO", name: "Laboratoire LRI — Informatique", nameEn: "LRI Research Lab", nameAr: "مخبر البحث في الإعلام الآلي", type: "LAB" as const },
    { facultyId: facTec.id, code: "RECTORATE-CENTRAL", name: "Rectorat & Vice-Rectorat UBMA", nameEn: "UBMA Rectorate", nameAr: "رئاسة جامعة باجي مختار", type: "RECTORATE" as const },
  ];

  for (const eu of extraUnitsData) {
    const u = await prisma.organizationalUnit.create({ data: eu });
    unitByCode.set(u.code, u);
  }

  for (const f of ubmaRef.faculties) {
    if (f.code === "FAC-TEC") continue;
    const fac = facultyByCode.get(f.code)!;
    const u = await prisma.organizationalUnit.create({
      data: {
        facultyId: fac.id,
        code: `DEPT-${f.code.replace("FAC-", "")}`,
        name: `Département Principal — ${f.name}`,
        nameEn: `Main Department — ${f.nameEn}`,
        nameAr: `القسم الرئيسي — ${f.nameAr}`,
        type: "DEPARTMENT",
      },
    });
    unitByCode.set(u.code, u);
  }

  // 3. System Settings (R13 v2.0 defaults)
  await prisma.systemSettings.create({
    data: {
      id: 1,
      priorityOrder: ["REGULAR_CLASS", "EXAM", "DEFENSE", "EVENT", "MEETING", "EXTERNAL_RENTAL"],
      examPriorityOrder: ["EXAM", "REGULAR_CLASS", "DEFENSE", "EVENT", "MEETING", "EXTERNAL_RENTAL"],
      autoApproveUsageTypes: [],
      openingHour: "07:30",
      closingHour: "18:30",
      closedDays: [5, 6],
      enforceOpeningHours: true,
      minLeadHours: 24,
      maxLeadDays: 90,
      reminderHours: 48,
      slaUrgentHours: 24,
      slaImportantHours: 72,
      slaNormalHours: 168,
      underusedThresholdPercent: 30,
      demoClockOffsetHours: 0,
      webhookUrl: "http://127.0.0.1:3000/api/v1/openapi.json",
    },
  });

  // 4. Users (11 Distinct R13 v2.0 Demo Accounts, password: Patrex2026!)
  const pwdHash = await bcrypt.hash("Patrex2026!", 10);

  const [
    uRectorate,
    uFaculty,
    uRoomMgr,
    uMaintMgr,
    uMaintAgent,
    uDeptInfo,
    uDeptMeca,
    uLabDir,
    uTeacher1,
    uTeacher2,
    uStudent,
  ] = await Promise.all([
    prisma.user.create({
      data: {
        email: "rectorate@patrex.local",
        passwordHash: pwdHash,
        fullName: "Prof. Mourad Belkacem (Rectorat N3)",
        fullNameAr: "أ.د. مراد بلقاسم (رئاسة الجامعة)",
        role: "RECTORATE",
        unitId: unitByCode.get("RECTORATE-CENTRAL")!.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "faculty@patrex.local",
        passwordHash: pwdHash,
        fullName: "Pr. Samir Benmoussa (Doyen/SG FAC-TEC N2)",
        fullNameAr: "أ. سمير بن موسى (عميد كلية التكنولوجيا)",
        role: "FACULTY",
        unitId: unitByCode.get("FAC-TEC-ADMIN")!.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "room.mgr@patrex.local",
        passwordHash: pwdHash,
        fullName: "Nabil Mansouri (Gestionnaire Salles A3)",
        fullNameAr: "نبيل منصوري (مسيّر القاعات)",
        role: "FACULTY_ROOM_MANAGER",
        unitId: unitByCode.get("SVC-PAT-TEC")!.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "maint.mgr@patrex.local",
        passwordHash: pwdHash,
        fullName: "Karim Bouzid (Resp. Maintenance A3)",
        fullNameAr: "كريم بوزيد (مسؤول الصيانة)",
        role: "MAINTENANCE_MANAGER",
        unitId: unitByCode.get("SVC-PAT-TEC")!.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "maint.agent@patrex.local",
        passwordHash: pwdHash,
        fullName: "Yacine Hamidi (Agent Maintenance A3)",
        fullNameAr: "ياسين حميدي (عون الصيانة)",
        role: "MAINTENANCE_AGENT",
        unitId: unitByCode.get("SVC-PAT-TEC")!.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "dept.info@patrex.local",
        passwordHash: pwdHash,
        fullName: "Dr. Amine Benaissa (Chef Dépt. INFO N1)",
        fullNameAr: "د. أمين بن عيسى (رئيس قسم الإعلام الآلي)",
        role: "DEPT_HEAD",
        unitId: unitByCode.get("DEPT-INFO")!.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "dept.meca@patrex.local",
        passwordHash: pwdHash,
        fullName: "Dr. Sofiane Benali (Chef Dépt. MECA N1)",
        fullNameAr: "د. سفيان بن علي (رئيس قسم الميكانيك)",
        role: "DEPT_HEAD",
        unitId: unitByCode.get("DEPT-MECA")!.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "lab.dir@patrex.local",
        passwordHash: pwdHash,
        fullName: "Prof. Nadia Zerrouki (Dir. Labo LRI N4)",
        fullNameAr: "أ.د. نادية زروقي (مديرة المخبر)",
        role: "LAB_DIRECTOR",
        unitId: unitByCode.get("LRI-INFO")!.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "teacher@patrex.local",
        passwordHash: pwdHash,
        fullName: "M. Adel Rahmani (Enseignant INFO A2)",
        fullNameAr: "أ. عادل رحماني (أستاذ)",
        role: "TEACHER",
        unitId: unitByCode.get("DEPT-INFO")!.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "teacher2@patrex.local",
        passwordHash: pwdHash,
        fullName: "Mme. Houda Merabet (Enseignante MECA A2)",
        fullNameAr: "أ. هدى مرابط (أستاذة)",
        role: "TEACHER",
        unitId: unitByCode.get("DEPT-MECA")!.id,
      },
    }),
    prisma.user.create({
      data: {
        email: "student@patrex.local",
        passwordHash: pwdHash,
        fullName: "Meriem Ziane (Étudiante A1)",
        fullNameAr: "مريم زيان (طالبة)",
        role: "STUDENT",
        unitId: unitByCode.get("DEPT-INFO")!.id,
      },
    }),
  ]);

  await prisma.departmentMembership.createMany({
    data: [
      { userId: uRectorate.id, unitId: unitByCode.get("RECTORATE-CENTRAL")!.id, membershipRole: "MANAGER", isPrimary: true, isActive: true },
      { userId: uFaculty.id, unitId: unitByCode.get("FAC-TEC-ADMIN")!.id, membershipRole: "MANAGER", isPrimary: true, isActive: true },
      { userId: uRoomMgr.id, unitId: unitByCode.get("SVC-PAT-TEC")!.id, membershipRole: "MANAGER", isPrimary: true, isActive: true },
      { userId: uMaintMgr.id, unitId: unitByCode.get("SVC-PAT-TEC")!.id, membershipRole: "STAFF", isPrimary: true, isActive: true },
      { userId: uMaintAgent.id, unitId: unitByCode.get("SVC-PAT-TEC")!.id, membershipRole: "STAFF", isPrimary: true, isActive: true },
      { userId: uDeptInfo.id, unitId: unitByCode.get("DEPT-INFO")!.id, membershipRole: "DEPT_HEAD", isPrimary: true, isActive: true },
      { userId: uDeptMeca.id, unitId: unitByCode.get("DEPT-MECA")!.id, membershipRole: "DEPT_HEAD", isPrimary: true, isActive: true },
      { userId: uLabDir.id, unitId: unitByCode.get("LRI-INFO")!.id, membershipRole: "LAB_MEMBER", isPrimary: true, isActive: true },
      { userId: uTeacher1.id, unitId: unitByCode.get("DEPT-INFO")!.id, membershipRole: "TEACHER", isPrimary: true, isActive: true },
      { userId: uTeacher2.id, unitId: unitByCode.get("DEPT-MECA")!.id, membershipRole: "TEACHER", isPrimary: true, isActive: true },
    ],
  });

  // 5. Tariffs
  const tariffs: Array<{ roomType: RoomType; hourlyRateDzd: number }> = [
    { roomType: "AMPHITHEATER", hourlyRateDzd: 14000 },
    { roomType: "TD_TP", hourlyRateDzd: 4500 },
    { roomType: "TEACHING_LAB", hourlyRateDzd: 6500 },
    { roomType: "MEETING_ROOM", hourlyRateDzd: 5500 },
    { roomType: "VIDEOCONFERENCE", hourlyRateDzd: 9000 },
    { roomType: "SPORTS_SPACE", hourlyRateDzd: 7000 },
  ];
  for (const tf of tariffs) {
    await prisma.roomTypeTariff.create({ data: tf });
  }

  // Helper to create Building + Sun-Thu 07:30-18:30 Opening Schedule + Block + Floor
  async function createBuildingWithStructure(params: {
    facultyId: string | null;
    ownerScope: OwnerScope;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    year: number;
    area: number;
    condition: RoomCondition;
  }) {
    const bld = await prisma.building.create({
      data: {
        facultyId: params.facultyId,
        ownerScope: params.ownerScope,
        code: params.code,
        name: params.name,
        nameEn: params.nameEn,
        nameAr: params.nameAr,
        address: "Campus Sidi Amar, Annaba",
        constructionYear: params.year,
        totalAreaSqm: params.area,
        condition: params.condition,
      },
    });

    for (let dow = 0; dow <= 6; dow++) {
      await prisma.buildingOpeningSchedule.create({
        data: {
          buildingId: bld.id,
          dayOfWeek: dow,
          openTime: "07:30",
          closeTime: "18:30",
          isClosed: dow === 5 || dow === 6,
        },
      });
    }

    const blk = await prisma.block.create({
      data: { buildingId: bld.id, code: "B1", name: "Bloc Central" },
    });
    const fl0 = await prisma.floor.create({
      data: { blockId: blk.id, levelNumber: 0, label: "RDC" },
    });
    const fl1 = await prisma.floor.create({
      data: { blockId: blk.id, levelNumber: 1, label: "1er Étage" },
    });
    return { bld, blk, fl0, fl1 };
  }

  // 6. Central Rectorate Building (2 Central Rooms) + 3 Buildings for FAC-TEC (42 Rooms) + 7 Faculty Sample Rooms
  const centralBld = await createBuildingWithStructure({
    facultyId: null,
    ownerScope: "RECTORATE",
    code: "BAT-RECTORAT",
    name: "Bâtiment Central Rectorat",
    nameEn: "Central Rectorate Building",
    nameAr: "المبنى المركزي لرئاسة الجامعة",
    year: 1998,
    area: 2600,
    condition: "GOOD",
  });

  const tecBldInfo = await createBuildingWithStructure({
    facultyId: facTec.id,
    ownerScope: "FACULTY",
    code: "TEC-INFO",
    name: "Pôle Informatique & Télécoms (FAC-TEC)",
    nameEn: "CS & Telecom Wing (FAC-TEC)",
    nameAr: "قطب الإعلام الآلي والاتصالات",
    year: 2012,
    area: 3400,
    condition: "GOOD",
  });

  const tecBldMeca = await createBuildingWithStructure({
    facultyId: facTec.id,
    ownerScope: "FACULTY",
    code: "TEC-MECA",
    name: "Bloc Génie Mécanique & Électrique",
    nameEn: "Mechanical & Electrical Block",
    nameAr: "مجمع الهندسة الميكانيكية والكهربائية",
    year: 2004,
    area: 4100,
    condition: "FAIR",
  });

  const tecBldAmphi = await createBuildingWithStructure({
    facultyId: facTec.id,
    ownerScope: "FACULTY",
    code: "TEC-AMPHI",
    name: "Espace Amphithéâtres & Visio FAC-TEC",
    nameEn: "FAC-TEC Amphitheaters & Visio",
    nameAr: "فضاء المدرجات والمحاضرات عن بعد",
    year: 2016,
    area: 2900,
    condition: "EXCELLENT",
  });

  const allRooms: Array<{
    id: string;
    code: string;
    name: string;
    type: RoomType;
    ownerScope: OwnerScope;
    facultyId: string | null;
    responsibleUnitId: string | null;
    status: RoomStatus;
    normalCapacity: number;
    maxCapacity: number;
    examCapacity: number;
  }> = [];

  async function addRoom(spec: {
    code: string;
    name: string;
    nameEn?: string;
    nameAr?: string;
    type: RoomType;
    ownerScope: OwnerScope;
    facultyId: string | null;
    buildingId: string;
    blockId: string;
    floorId: string;
    normalCapacity: number;
    maxCapacity: number;
    responsibleUnitId: string | null;
    responsibleStaffId?: string | null;
    facilities: string[];
    wheelchairAccess?: boolean;
    status?: RoomStatus;
    condition?: RoomCondition;
    year?: number;
    area?: number;
    externalRentEligible?: boolean;
    hourlyRateDzd?: number | null;
  }) {
    const r = await prisma.room.create({
      data: {
        code: spec.code,
        name: spec.name,
        nameEn: spec.nameEn || spec.name,
        nameAr: spec.nameAr || spec.name,
        type: spec.type,
        ownerScope: spec.ownerScope,
        facultyId: spec.facultyId,
        buildingId: spec.buildingId,
        blockId: spec.blockId,
        floorId: spec.floorId,
        normalCapacity: spec.normalCapacity,
        maxCapacity: spec.maxCapacity,
        examCapacity: examCap(spec.normalCapacity),
        facilities: spec.facilities,
        wheelchairAccess: spec.wheelchairAccess ?? true,
        freeUseEligible: spec.type === "SPORTS_SPACE" || spec.type === "TD_TP",
        responsibleUnitId: spec.responsibleUnitId,
        responsibleStaffId: spec.responsibleStaffId ?? uRoomMgr.id,
        status: spec.status ?? "AVAILABLE",
        areaSqm: spec.area ?? 75,
        constructionYear: spec.year ?? 2012,
        condition: spec.condition ?? "GOOD",
        estimatedValue: 8500000,
        externalRentEligible: spec.externalRentEligible ?? true,
        hourlyRateDzd: spec.hourlyRateDzd ?? null,
      },
    });
    allRooms.push(r);
    return r;
  }

  // Central Rooms (RECTORATE)
  await addRoom({
    code: "RECT-AUD-01",
    name: "Auditorium Central du Rectorat",
    nameEn: "Rectorate Central Auditorium",
    nameAr: "القاعة الشرفية المركزية للرئاسة",
    type: "AMPHITHEATER",
    ownerScope: "RECTORATE",
    facultyId: null,
    buildingId: centralBld.bld.id,
    blockId: centralBld.blk.id,
    floorId: centralBld.fl0.id,
    normalCapacity: 320,
    maxCapacity: 360,
    responsibleUnitId: null,
    responsibleStaffId: uRectorate.id,
    facilities: ["projector", "sound_system", "ac", "videoconf", "wifi"],
    area: 380,
    year: 1998,
    hourlyRateDzd: 22000,
  });

  await addRoom({
    code: "RECT-VIS-01",
    name: "Salle Visioconférence Internationale Rectorat",
    nameEn: "Rectorate International Videoconf Hall",
    nameAr: "قاعة المحاضرات الدولية عن بعد",
    type: "VIDEOCONFERENCE",
    ownerScope: "RECTORATE",
    facultyId: null,
    buildingId: centralBld.bld.id,
    blockId: centralBld.blk.id,
    floorId: centralBld.fl1.id,
    normalCapacity: 50,
    maxCapacity: 60,
    responsibleUnitId: null,
    responsibleStaffId: uRectorate.id,
    facilities: ["videoconf", "projector", "ac", "wifi"],
    area: 95,
    year: 2018,
  });

  // FAC-TEC Shared Amphitheaters + Visio + Meeting + Sport
  const amphi1 = await addRoom({
    code: "AMPHI-1",
    name: "Amphithéâtre Ibn Rochd (Partagé)",
    nameEn: "Ibn Rochd Amphitheater (Shared)",
    nameAr: "مدرج ابن رشد (مشترك)",
    type: "AMPHITHEATER",
    ownerScope: "FACULTY",
    facultyId: facTec.id,
    buildingId: tecBldAmphi.bld.id,
    blockId: tecBldAmphi.blk.id,
    floorId: tecBldAmphi.fl0.id,
    normalCapacity: 220,
    maxCapacity: 240,
    responsibleUnitId: null, // shared via SemesterRoomAllocation
    facilities: ["projector", "sound_system", "ac", "wifi"],
    area: 260,
    year: 2016,
  });

  const amphi2 = await addRoom({
    code: "AMPHI-2",
    name: "Amphithéâtre Al-Khawarizmi (Partagé)",
    nameEn: "Al-Khawarizmi Amphitheater (Shared)",
    nameAr: "مدرج الخوارزمي (مشترك)",
    type: "AMPHITHEATER",
    ownerScope: "FACULTY",
    facultyId: facTec.id,
    buildingId: tecBldAmphi.bld.id,
    blockId: tecBldAmphi.blk.id,
    floorId: tecBldAmphi.fl0.id,
    normalCapacity: 180,
    maxCapacity: 200,
    responsibleUnitId: null,
    facilities: ["projector", "sound_system", "ac", "wifi"],
    area: 220,
    year: 2016,
  });

  await addRoom({
    code: "VISIO-TEC-01",
    name: "Salle Visio Soutenances FAC-TEC",
    type: "VIDEOCONFERENCE",
    ownerScope: "FACULTY",
    facultyId: facTec.id,
    buildingId: tecBldAmphi.bld.id,
    blockId: tecBldAmphi.blk.id,
    floorId: tecBldAmphi.fl1.id,
    normalCapacity: 40,
    maxCapacity: 45,
    responsibleUnitId: null,
    facilities: ["videoconf", "projector", "ac", "wifi"],
  });

  await addRoom({
    code: "VISIO-TEC-02",
    name: "Salle Visio INFO",
    type: "VIDEOCONFERENCE",
    ownerScope: "FACULTY",
    facultyId: facTec.id,
    buildingId: tecBldInfo.bld.id,
    blockId: tecBldInfo.blk.id,
    floorId: tecBldInfo.fl1.id,
    normalCapacity: 36,
    maxCapacity: 42,
    responsibleUnitId: unitByCode.get("DEPT-INFO")!.id,
    facilities: ["videoconf", "projector", "wifi"],
  });

  // 14 INFO Rooms (TD + Labs)
  for (let i = 1; i <= 10; i++) {
    const code = `INFO-TD-${String(i).padStart(2, "0")}`;
    await addRoom({
      code,
      name: `Salle TD Informatique ${i}`,
      nameEn: `CS Tutorial Room ${i}`,
      nameAr: `قاعة الأعمال الموجهة إعلام آلي ${i}`,
      type: "TD_TP",
      ownerScope: "FACULTY",
      facultyId: facTec.id,
      buildingId: tecBldInfo.bld.id,
      blockId: tecBldInfo.blk.id,
      floorId: i <= 5 ? tecBldInfo.fl0.id : tecBldInfo.fl1.id,
      normalCapacity: 40,
      maxCapacity: 46,
      responsibleUnitId: unitByCode.get("DEPT-INFO")!.id,
      facilities: ["projector", "whiteboard", "wifi", "ac"],
      wheelchairAccess: i !== 7,
    });
  }

  for (let i = 1; i <= 4; i++) {
    await addRoom({
      code: `INFO-LAB-${String(i).padStart(2, "0")}`,
      name: `Laboratoire TP Réseaux & IA ${i}`,
      type: "TEACHING_LAB",
      ownerScope: "FACULTY",
      facultyId: facTec.id,
      buildingId: tecBldInfo.bld.id,
      blockId: tecBldInfo.blk.id,
      floorId: tecBldInfo.fl1.id,
      normalCapacity: 28,
      maxCapacity: 32,
      responsibleUnitId: unitByCode.get("DEPT-INFO")!.id,
      facilities: ["computers", "projector", "ac", "wifi"],
      status: i === 4 ? "MAINTENANCE" : "AVAILABLE",
    });
  }

  // 12 MECA & ELEC Rooms
  for (let i = 1; i <= 8; i++) {
    await addRoom({
      code: `MECA-TD-${String(i).padStart(2, "0")}`,
      name: `Salle TD Mécanique ${i}`,
      type: "TD_TP",
      ownerScope: "FACULTY",
      facultyId: facTec.id,
      buildingId: tecBldMeca.bld.id,
      blockId: tecBldMeca.blk.id,
      floorId: i <= 4 ? tecBldMeca.fl0.id : tecBldMeca.fl1.id,
      normalCapacity: 36,
      maxCapacity: 42,
      responsibleUnitId: unitByCode.get("DEPT-MECA")!.id,
      facilities: ["whiteboard", "projector", "wifi"],
      status: i === 8 ? "MAINTENANCE" : "AVAILABLE",
      condition: i >= 7 ? "POOR" : "FAIR",
      year: 2004,
    });
  }

  for (let i = 1; i <= 4; i++) {
    await addRoom({
      code: `ELEC-TP-${String(i).padStart(2, "0")}`,
      name: `Salle TP Électronique ${i}`,
      type: "TEACHING_LAB",
      ownerScope: "FACULTY",
      facultyId: facTec.id,
      buildingId: tecBldMeca.bld.id,
      blockId: tecBldMeca.blk.id,
      floorId: tecBldMeca.fl1.id,
      normalCapacity: 26,
      maxCapacity: 30,
      responsibleUnitId: unitByCode.get("DEPT-ELEC")!.id,
      facilities: ["lab_benches", "projector", "wifi"],
    });
  }

  // 8 Pool & Special Rooms in FAC-TEC (total FAC-TEC = 42 rooms)
  for (let i = 1; i <= 6; i++) {
    await addRoom({
      code: `POOL-TEC-${String(i).padStart(2, "0")}`,
      name: `Salle Polyvalente Faculté ${i}`,
      type: "TD_TP",
      ownerScope: "FACULTY",
      facultyId: facTec.id,
      buildingId: tecBldAmphi.bld.id,
      blockId: tecBldAmphi.blk.id,
      floorId: tecBldAmphi.fl1.id,
      normalCapacity: 44,
      maxCapacity: 50,
      responsibleUnitId: null, // unassigned pool managed by A3 Room Manager
      facilities: ["projector", "whiteboard", "ac", "wifi"],
    });
  }

  await addRoom({
    code: "REUN-TEC-01",
    name: "Salle du Conseil Scientifique FAC-TEC",
    type: "MEETING_ROOM",
    ownerScope: "FACULTY",
    facultyId: facTec.id,
    buildingId: tecBldInfo.bld.id,
    blockId: tecBldInfo.blk.id,
    floorId: tecBldInfo.fl0.id,
    normalCapacity: 24,
    maxCapacity: 28,
    responsibleUnitId: null,
    facilities: ["videoconf", "projector", "ac", "wifi"],
  });

  await addRoom({
    code: "SPORT-TEC-01",
    name: "Halle Sportive Universitaire Sidi Amar",
    type: "SPORTS_SPACE",
    ownerScope: "FACULTY",
    facultyId: facTec.id,
    buildingId: tecBldMeca.bld.id,
    blockId: tecBldMeca.blk.id,
    floorId: tecBldMeca.fl0.id,
    normalCapacity: 80,
    maxCapacity: 100,
    responsibleUnitId: null,
    facilities: ["sound_system", "wifi"],
  });

  // Remaining 7 UBMA faculties (1 building + 2 rooms each = 14 rooms across 7 faculties)
  for (const f of ubmaRef.faculties) {
    if (f.code === "FAC-TEC") continue;
    const fac = facultyByCode.get(f.code)!;
    const short = f.code.replace("FAC-", "");
    const dept = unitByCode.get(`DEPT-${short}`)!;
    const bStruct = await createBuildingWithStructure({
      facultyId: fac.id,
      ownerScope: "FACULTY",
      code: `BAT-${short}`,
      name: `Bâtiment Principal — ${f.name}`,
      nameEn: `Main Building — ${f.nameEn}`,
      nameAr: `المبنى الرئيسي — ${f.nameAr}`,
      year: 2010,
      area: 1800,
      condition: "GOOD",
    });

    await addRoom({
      code: `${short}-TD-01`,
      name: `Salle TD 01 — ${f.code}`,
      type: "TD_TP",
      ownerScope: "FACULTY",
      facultyId: fac.id,
      buildingId: bStruct.bld.id,
      blockId: bStruct.blk.id,
      floorId: bStruct.fl0.id,
      normalCapacity: 40,
      maxCapacity: 48,
      responsibleUnitId: dept.id,
      facilities: ["projector", "whiteboard", "wifi"],
    });

    await addRoom({
      code: `${short}-AMPHI-01`,
      name: `Amphithéâtre — ${f.code}`,
      type: "AMPHITHEATER",
      ownerScope: "FACULTY",
      facultyId: fac.id,
      buildingId: bStruct.bld.id,
      blockId: bStruct.blk.id,
      floorId: bStruct.fl0.id,
      normalCapacity: 160,
      maxCapacity: 180,
      responsibleUnitId: dept.id,
      facilities: ["projector", "sound_system", "ac", "wifi"],
    });
  }

  // 7. M2 Academic Semesters & Allocations
  const semPrev = await prisma.academicSemester.create({
    data: {
      code: "2025-S2",
      name: "Semestre 2 (2025/2026 — Archivé)",
      nameEn: "Semester 2 (2025/2026 — Archived)",
      nameAr: "السداسي الثاني (مؤرشف)",
      startDate: algiersSlot(-220, "00:00"),
      endDate: algiersSlot(-65, "23:59"),
      status: SemesterStatus.ARCHIVED,
    },
  });

  const semCurrent = await prisma.academicSemester.create({
    data: {
      code: "2026-S1",
      name: "Semestre 1 (2026/2027 — En cours)",
      nameEn: "Semester 1 (2026/2027 — Active)",
      nameAr: "السداسي الأول 2026/2027 (جاري)",
      startDate: algiersSlot(-60, "00:00"),
      endDate: algiersSlot(120, "23:59"),
      status: SemesterStatus.PUBLISHED,
    },
  });

  await prisma.academicSemester.create({
    data: {
      code: "2026-S2",
      name: "Semestre 2 (2026/2027 — Brouillon)",
      nameEn: "Semester 2 (2026/2027 — Draft)",
      nameAr: "السداسي الثاني 2026/2027 (مسودة)",
      startDate: algiersSlot(125, "00:00"),
      endDate: algiersSlot(260, "23:59"),
      status: SemesterStatus.DRAFT,
    },
  });

  // Seed 2025-S2 + 2026-S1 exclusive allocations & shared amphi allocations
  for (const rm of allRooms) {
    if (rm.ownerScope !== "FACULTY") continue;

    if (rm.code === "AMPHI-1") {
      const alloc = await prisma.semesterRoomAllocation.create({
        data: {
          semesterId: semCurrent.id,
          roomId: rm.id,
          assignedUnitId: null,
          isShared: true,
          status: AllocationStatus.PUBLISHED,
          preparedById: uRoomMgr.id,
          validatedById: uFaculty.id,
          publishedAt: algiersSlot(-58, "09:00"),
          notes: "Partagé hebdomadairement entre INFO (Dim/Mar) et MECA (Lun/Mer)",
        },
      });
      await prisma.sharedAllocationSlot.createMany({
        data: [
          {
            allocationId: alloc.id,
            semesterId: semCurrent.id,
            roomId: rm.id,
            unitId: unitByCode.get("DEPT-INFO")!.id,
            dayOfWeek: 0,
            startTime: "08:00",
            endTime: "12:30",
          },
          {
            allocationId: alloc.id,
            semesterId: semCurrent.id,
            roomId: rm.id,
            unitId: unitByCode.get("DEPT-MECA")!.id,
            dayOfWeek: 1,
            startTime: "08:00",
            endTime: "12:30",
          },
          {
            allocationId: alloc.id,
            semesterId: semCurrent.id,
            roomId: rm.id,
            unitId: unitByCode.get("DEPT-INFO")!.id,
            dayOfWeek: 2,
            startTime: "08:00",
            endTime: "12:30",
          },
          {
            allocationId: alloc.id,
            semesterId: semCurrent.id,
            roomId: rm.id,
            unitId: unitByCode.get("DEPT-MECA")!.id,
            dayOfWeek: 3,
            startTime: "08:00",
            endTime: "12:30",
          },
        ],
      });
      continue;
    }

    if (rm.code === "AMPHI-2") {
      const alloc = await prisma.semesterRoomAllocation.create({
        data: {
          semesterId: semCurrent.id,
          roomId: rm.id,
          assignedUnitId: null,
          isShared: true,
          status: AllocationStatus.PUBLISHED,
          preparedById: uRoomMgr.id,
          validatedById: uFaculty.id,
          publishedAt: algiersSlot(-58, "09:00"),
        },
      });
      await prisma.sharedAllocationSlot.createMany({
        data: [
          {
            allocationId: alloc.id,
            semesterId: semCurrent.id,
            roomId: rm.id,
            unitId: unitByCode.get("DEPT-ELEC")!.id,
            dayOfWeek: 0,
            startTime: "08:00",
            endTime: "12:30",
          },
          {
            allocationId: alloc.id,
            semesterId: semCurrent.id,
            roomId: rm.id,
            unitId: unitByCode.get("DEPT-ELTH")!.id,
            dayOfWeek: 4,
            startTime: "08:00",
            endTime: "12:30",
          },
        ],
      });
      continue;
    }

    const isDraftPool = rm.code === "POOL-TEC-01" || rm.code === "POOL-TEC-02";
    await prisma.semesterRoomAllocation.create({
      data: {
        semesterId: semCurrent.id,
        roomId: rm.id,
        assignedUnitId: isDraftPool ? unitByCode.get("DEPT-INFO")!.id : rm.responsibleUnitId,
        isShared: false,
        status: isDraftPool ? AllocationStatus.DRAFT : AllocationStatus.PUBLISHED,
        preparedById: uRoomMgr.id,
        validatedById: isDraftPool ? null : uFaculty.id,
        publishedAt: isDraftPool ? null : algiersSlot(-58, "09:00"),
      },
    });

    if (rm.responsibleUnitId) {
      await prisma.semesterRoomAllocation.create({
        data: {
          semesterId: semPrev.id,
          roomId: rm.id,
          assignedUnitId: rm.responsibleUnitId,
          isShared: false,
          status: AllocationStatus.PUBLISHED,
          preparedById: uRoomMgr.id,
          validatedById: uFaculty.id,
          publishedAt: algiersSlot(-215, "09:00"),
        },
      });
    }
  }

  // 8. 300 R7 Furniture & Equipment Inventory Items
  const categories = [
    { cat: "FURNITURE", desc: "Table universitaire double acier/bois" },
    { cat: "FURNITURE", desc: "Chaise amphithéâtre / étudiant" },
    { cat: "AV_IT", desc: "Vidéoprojecteur Laser WUXGA" },
    { cat: "AV_IT", desc: "Poste informatique pédagogique Dell/HP" },
    { cat: "CLIMATE", desc: "Climatiseur Split Inverter 18000 BTU" },
    { cat: "BOARD", desc: "Tableau blanc magnétique grand format" },
  ];
  const conditions: RoomCondition[] = ["EXCELLENT", "GOOD", "GOOD", "FAIR", "GOOD"];
  const inventoryItemsCreated: Array<{ id: string; currentRoomId: string; inventoryCode: string }> = [];

  for (let idx = 1; idx <= 300; idx++) {
    const targetRoom = allRooms[(idx - 1) % allRooms.length];
    const tpl = categories[(idx - 1) % categories.length];
    const code = `R7-INV-2026-${String(idx).padStart(4, "0")}`;
    const item = await prisma.inventoryItem.create({
      data: {
        inventoryCode: code,
        description: `${tpl.desc} #${idx}`,
        category: tpl.cat,
        condition: conditions[idx % conditions.length],
        entryDate: algiersSlot(-365 + (idx % 120), "09:00"),
        currentRoomId: targetRoom.id,
      },
    });
    await prisma.inventoryMovement.create({
      data: {
        itemId: item.id,
        fromRoomId: null,
        toRoomId: targetRoom.id,
        actorId: uRoomMgr.id,
        reason: "Inventaire initial R7 Patrex v2.0",
        movedAt: item.entryDate,
      },
    });
    inventoryItemsCreated.push(item);
  }

  // 9. RG-04 Academic Calendar Entries (Holidays, Vacations, Exam Period, Ramadan)
  let holidayDemoDate = algiersDateStr(12);
  for (let d = 10; d <= 16; d++) {
    const cand = algiersDateStr(d);
    const dow = new Date(`${cand}T12:00:00+01:00`).getUTCDay();
    if (dow >= 0 && dow <= 4) {
      holidayDemoDate = cand;
      break;
    }
  }
  await prisma.academicCalendarEntry.createMany({
    data: [
      {
        code: "HOL-FIXED-DEMO",
        title: "Journée Nationale / Jour Férié Universitaire",
        titleEn: "National Academic Holiday",
        titleAr: "يوم عطلة وطنية جامعية",
        type: AcademicCalendarType.HOLIDAY,
        startDate: holidayDemoDate,
        endDate: holidayDemoDate,
        sourceSystem: "R2",
      },
      {
        code: "HOL-HIST-01",
        title: "Jour Férié Antérieur",
        titleEn: "Previous Public Holiday",
        titleAr: "عطلة سابقة",
        type: AcademicCalendarType.HOLIDAY,
        startDate: algiersDateStr(-30),
        endDate: algiersDateStr(-30),
        sourceSystem: "R2",
      },
      {
        code: "VAC-HIVER",
        title: "Vacances Universitaires d'Hiver",
        titleEn: "Winter Academic Break",
        titleAr: "العطلة الجامعية الشتوية",
        type: AcademicCalendarType.VACATION,
        startDate: algiersDateStr(35),
        endDate: algiersDateStr(42),
        sourceSystem: "R2",
      },
      {
        code: "EXAM-S1-2026",
        title: "Période Officielle des Examens S1 (EMD)",
        titleEn: "Official S1 Exams Period (EMD)",
        titleAr: "فترة الامتحانات الرسمية للسداسي الأول",
        type: AcademicCalendarType.EXAM_PERIOD,
        startDate: algiersDateStr(20),
        endDate: algiersDateStr(32),
        sourceSystem: "R2",
      },
      {
        code: "RAMADAN-2026",
        title: "Horaires Aménagés Ramadan",
        titleEn: "Ramadan Adjusted Timetable",
        titleAr: "التوقيت المكيّف لشهر رمضان",
        type: AcademicCalendarType.RAMADAN,
        startDate: algiersDateStr(50),
        endDate: algiersDateStr(79),
        sourceSystem: "R2",
      },
    ],
  });

  await prisma.ramadanTimetableSlot.createMany({
    data: [
      { standardStart: "08:00", standardEnd: "09:30", ramadanStart: "08:30", ramadanEnd: "09:45" },
      { standardStart: "09:30", standardEnd: "11:00", ramadanStart: "09:50", ramadanEnd: "11:05" },
      { standardStart: "11:00", standardEnd: "12:30", ramadanStart: "11:10", ramadanEnd: "12:25" },
      { standardStart: "13:00", standardEnd: "14:30", ramadanStart: "13:15", ramadanEnd: "14:30" },
      { standardStart: "14:30", standardEnd: "16:00", ramadanStart: "14:35", ramadanEnd: "15:50" },
      { standardStart: "16:00", standardEnd: "17:30", ramadanStart: "15:55", ramadanEnd: "17:10" },
    ],
  });

  // 10. 150 Reservations (including 20 past R2 sessions without open attendance + USED/NOT_USED/UNKNOWN + Central + Other 7 Faculties)
  const infoRooms = allRooms.filter((r) => r.code.startsWith("INFO-TD-"));
  const otherRooms = allRooms.filter((r) => !r.code.startsWith("INFO-TD-"));
  const slotPairs = getTeachingSlots(DEFAULT_TIMETABLE_SLOTS).map((s) => [s.startTime, s.endTime] as const);

  // Track used room+day+slot so EXCLUDE constraint never collides!
  const occupiedKeys = new Set<string>();

  let resCount = 0;
  // 20 past R2 EDT sessions WITHOUT open attendance
  for (let i = 0; i < 20; i++) {
    const dayOffset = -((i % 12) + 2);
    const dStr = algiersDateStr(dayOffset);
    const dow = new Date(`${dStr}T12:00:00+01:00`).getUTCDay();
    const adjDay = dow === 5 ? dayOffset - 1 : dow === 6 ? dayOffset - 2 : dayOffset;
    const room = infoRooms[i % infoRooms.length];
    const [st, et] = slotPairs[Math.floor(i / infoRooms.length) % slotPairs.length];
    const key = `${room.id}:${algiersDateStr(adjDay)}:${st}`;
    if (occupiedKeys.has(key)) continue;
    occupiedKeys.add(key);

    await prisma.reservation.create({
      data: {
        referenceCode: `R2-PAST-${String(i + 1).padStart(3, "0")}`,
        roomId: room.id,
        requesterId: uTeacher1.id,
        startTime: algiersSlot(adjDay, st),
        endTime: algiersSlot(adjDay, et),
        purpose: `Cours L2/L3 R2 sans pointage #${i + 1}`,
        usageType: UsageType.REGULAR_CLASS,
        headcount: 30,
        requiredEquipment: ["projector"],
        status: ReservationStatus.CONFIRMED,
        sourceSystem: "R2",
        attendanceOpened: null,
        usageStatus: UsageDeclarationStatus.UNKNOWN,
        usageSource: UsageDeclarationSource.NONE,
        decidedById: uDeptInfo.id,
        decidedAt: algiersSlot(adjDay - 3, "10:00"),
      },
    });
    resCount++;
  }

  // Fill remaining up to 150 realistic bookings across rooms & usages
  let attempt = 0;
  while (resCount < 150 && attempt < 600) {
    attempt++;
    const dayOffset = ((attempt * 3) % 45) - 20;
    const dStr = algiersDateStr(dayOffset);
    const dow = new Date(`${dStr}T12:00:00+01:00`).getUTCDay();
    if (dow === 5 || dow === 6) continue;
    if (dayOffset === 14 || (dayOffset >= 35 && dayOffset <= 42)) continue;

    const rm = otherRooms[attempt % otherRooms.length];
    if (rm.status === "MAINTENANCE" || rm.type === "SPORTS_SPACE" || rm.type === "MEETING_ROOM") continue;

    const [st, et] = slotPairs[attempt % slotPairs.length];
    const key = `${rm.id}:${dStr}:${st}`;
    if (occupiedKeys.has(key)) continue;
    occupiedKeys.add(key);

    const isPast = dayOffset < 0;
    const status: ReservationStatus =
      dayOffset > 2 && attempt % 11 === 0
        ? "REQUESTED"
        : attempt % 23 === 0
          ? "REFUSED"
          : "CONFIRMED";

    const usageType: UsageType =
      attempt % 13 === 0
        ? "EXAM"
        : attempt % 17 === 0
          ? "DEFENSE"
          : attempt % 9 === 0
            ? "EVENT"
            : "REGULAR_CLASS";

    const usageStatus: UsageDeclarationStatus =
      isPast && status === "CONFIRMED"
        ? attempt % 4 === 0
          ? "NOT_USED"
          : "USED"
        : "UNKNOWN";

    await prisma.reservation.create({
      data: {
        referenceCode: `PAT-${String(resCount + 1).padStart(4, "0")}`,
        roomId: rm.id,
        requesterId: rm.code.startsWith("MECA") ? uTeacher2.id : uTeacher1.id,
        startTime: algiersSlot(dayOffset, st),
        endTime: algiersSlot(dayOffset, et),
        purpose: `${usageType} — Séance ${rm.code} (#${resCount + 1})`,
        usageType,
        isEmd: usageType === "EXAM",
        headcount: Math.min(rm.examCapacity, 28),
        requiredEquipment: [],
        status,
        sourceSystem: attempt % 3 === 0 ? "R2" : "WEB",
        attendanceOpened:
          attempt % 3 === 0 && isPast ? usageStatus === "USED" : null,
        usageStatus,
        usageSource:
          usageStatus === "UNKNOWN"
            ? "NONE"
            : attempt % 3 === 0
              ? "R2_ATTENDANCE_IMPORT"
              : "REQUESTER_SELF_DECLARATION",
        qrToken: status === "CONFIRMED" ? crypto.randomUUID() : null,
        decidedById: status === "REQUESTED" ? null : uDeptInfo.id,
        decidedAt: status === "REQUESTED" ? null : algiersSlot(dayOffset - 2, "10:00"),
      },
    });
    resCount++;
  }

  // 11. 10 Maintenance Tickets (incl. 1 SLA OVERDUE + 2 recent faults on INFO-TD-02 so next = 3rd in 30d)
  const infoTd02 = infoRooms.find((r) => r.code === "INFO-TD-02")!;
  const infoLab04 = allRooms.find((r) => r.code === "INFO-LAB-04")!;
  const mecaTd08 = allRooms.find((r) => r.code === "MECA-TD-08")!;

  const ticketSpecs: Array<{
    num: string;
    roomId: string;
    reporterId: string;
    assignedAgentId: string | null;
    desc: string;
    urgency: UrgencyLevel;
    status: MaintenanceStatus;
    isBlocking: boolean;
    slaHours: number;
    createdOffsetHours: number;
    actualCost: number | null;
    quoteAmount: number | null;
  }> = [
      {
        num: "TCK-2026-OVERDUE",
        roomId: mecaTd08.id,
        reporterId: uTeacher2.id,
        assignedAgentId: uMaintAgent.id,
        desc: "Tableau électrique instable — Dépassement SLA Urgent 24h",
        urgency: "CRITICAL",
        status: "SCHEDULED",
        isBlocking: true,
        slaHours: 24,
        createdOffsetHours: -30, // SLA due 6h ago -> OVERDUE FIRST in TB-02!
        actualCost: null,
        quoteAmount: 42000,
      },
      {
        num: "TCK-2026-REC01",
        roomId: infoTd02.id,
        reporterId: uTeacher1.id,
        assignedAgentId: uMaintAgent.id,
        desc: "Panne #1/30j — Prise HDMI vidéoprojecteur défectueuse",
        urgency: "MEDIUM",
        status: "CLOSED",
        isBlocking: false,
        slaHours: 168,
        createdOffsetHours: -240,
        actualCost: 8500,
        quoteAmount: 9000,
      },
      {
        num: "TCK-2026-REC02",
        roomId: infoTd02.id,
        reporterId: uStudent.id,
        assignedAgentId: uMaintAgent.id,
        desc: "Panne #2/30j — Faux contact éclairage rangée B",
        urgency: "MEDIUM",
        status: "CLOSED",
        isBlocking: false,
        slaHours: 168,
        createdOffsetHours: -120,
        actualCost: 11200,
        quoteAmount: 12000,
      },
      {
        num: "TCK-2026-0004",
        roomId: infoLab04.id,
        reporterId: uDeptInfo.id,
        assignedAgentId: uMaintAgent.id,
        desc: "Clim en panne & switch réseau hors service",
        urgency: "HIGH",
        status: "IN_PROGRESS",
        isBlocking: true,
        slaHours: 72,
        createdOffsetHours: -18,
        actualCost: null,
        quoteAmount: 55000,
      },
      {
        num: "TCK-2026-0005",
        roomId: amphi1.id,
        reporterId: uStudent.id,
        assignedAgentId: null,
        desc: "Micro pupitre sans fil intermittent",
        urgency: "MEDIUM",
        status: "REPORTED",
        isBlocking: false,
        slaHours: 168,
        createdOffsetHours: -5,
        actualCost: null,
        quoteAmount: null,
      },
      {
        num: "TCK-2026-0006",
        roomId: amphi2.id,
        reporterId: uTeacher1.id,
        assignedAgentId: uMaintAgent.id,
        desc: "Remplacement lampe vidéoprojecteur",
        urgency: "LOW",
        status: "CLOSED",
        isBlocking: false,
        slaHours: 168,
        createdOffsetHours: -400,
        actualCost: 29000,
        quoteAmount: 30000,
      },
      {
        num: "TCK-2026-0007",
        roomId: allRooms.find((r) => r.code === "RECT-AUD-01")!.id,
        reporterId: uRectorate.id,
        assignedAgentId: null,
        desc: "Vérification préventive sonorisation auditorium",
        urgency: "LOW",
        status: "CLOSED",
        isBlocking: false,
        slaHours: 168,
        createdOffsetHours: -500,
        actualCost: 18000,
        quoteAmount: 18000,
      },
      {
        num: "TCK-2026-0008",
        roomId: allRooms.find((r) => r.code === "INFO-TD-03")!.id,
        reporterId: uTeacher1.id,
        assignedAgentId: uMaintAgent.id,
        desc: "Serrure porte d'accès bloquée",
        urgency: "HIGH",
        status: "ACCEPTED",
        isBlocking: false,
        slaHours: 72,
        createdOffsetHours: -20,
        actualCost: 7500,
        quoteAmount: 8000,
      },
      {
        num: "TCK-2026-0009",
        roomId: allRooms.find((r) => r.code === "MECA-TD-01")!.id,
        reporterId: uDeptMeca.id,
        assignedAgentId: null,
        desc: "Vitre fissurée côté cour",
        urgency: "MEDIUM",
        status: "REPORTED",
        isBlocking: false,
        slaHours: 168,
        createdOffsetHours: -10,
        actualCost: null,
        quoteAmount: null,
      },
      {
        num: "TCK-2026-0010",
        roomId: allRooms.find((r) => r.code === "ELEC-TP-01")!.id,
        reporterId: uTeacher2.id,
        assignedAgentId: uMaintAgent.id,
        desc: "Calibration banc d'essai oscilloscopes",
        urgency: "HIGH",
        status: "SCHEDULED",
        isBlocking: true,
        slaHours: 72,
        createdOffsetHours: -8,
        actualCost: null,
        quoteAmount: 36000,
      },
    ];

  const nowMs = Date.now();
  for (const tk of ticketSpecs) {
    const createdAt = new Date(nowMs + tk.createdOffsetHours * 3600 * 1000);
    const dueAt = new Date(createdAt.getTime() + tk.slaHours * 3600 * 1000);
    const created = await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: tk.num,
        roomId: tk.roomId,
        inventoryItemId: inventoryItemsCreated[0]?.id ?? null,
        reporterId: tk.reporterId,
        assignedAgentId: tk.assignedAgentId,
        description: tk.desc,
        urgency: tk.urgency,
        interventionType: MaintenanceInterventionType.CORRECTIVE,
        category: TicketCategory.EQUIPMENT,
        isBlocking: tk.isBlocking,
        slaHours: tk.slaHours,
        dueAt,
        status: tk.status,
        progressPercent: tk.status === "CLOSED" || tk.status === "ACCEPTED" ? 100 : tk.status === "IN_PROGRESS" ? 50 : 15,
        scheduledStart:
          tk.status === "SCHEDULED" || tk.status === "IN_PROGRESS"
            ? algiersSlot(1, "09:00")
            : null,
        scheduledEnd:
          tk.status === "SCHEDULED" || tk.status === "IN_PROGRESS"
            ? algiersSlot(1, "13:00")
            : null,
        actualCost: tk.actualCost,
        quoteAmount: tk.quoteAmount,
        createdAt,
      },
    });
    await prisma.maintenanceTimeline.create({
      data: {
        ticketId: created.id,
        actorId: tk.reporterId,
        status: tk.status,
        progressPercent: created.progressPercent,
        note: tk.desc,
        createdAt,
      },
    });
  }

  // 12. Preventive Contracts & Condition Report
  const c1 = await prisma.maintenanceContract.create({
    data: {
      contractCode: "CTR-HVAC-2026",
      title: "Maintenance préventive climatisation FAC-TEC",
      providerName: "ClimEst Annaba SARL",
      providerContact: "contact@climest.dz",
      frequency: "QUARTERLY",
      annualCost: 480000,
      startDate: algiersSlot(-180, "08:00"),
      endDate: algiersSlot(185, "18:00"),
      nextInspectionDate: algiersSlot(7, "09:00"),
      reminderDaysBefore: 14,
      isActive: true,
    },
  });
  await prisma.contractRoom.create({ data: { contractId: c1.id, roomId: amphi1.id } });

  await prisma.conditionReport.create({
    data: {
      facultyId: facTec.id,
      year: 2026,
      title: "État annuel du patrimoine FAC-TEC 2026",
      summary: "Inspection annuelle Bâtiments INFO, MECA & Amphithéâtres.",
      status: "VALIDATED",
      totalBudget: 1250000,
      createdById: uRoomMgr.id,
      findings: {
        create: [
          {
            buildingId: tecBldMeca.bld.id,
            roomId: mecaTd08.id,
            title: "Réfection tableau électrique & peinture MECA-TD-08",
            description: "Mise en conformité sécurité électrique requise.",
            category: "SAFETY",
            isMajor: true,
            priority: "HIGH",
            estimatedBudget: 1250000,
          },
        ],
      },
    },
  });

  // 13. API Clients (R2 Timetable + R6 Events)
  await prisma.apiClient.createMany({
    data: [
      {
        name: "R2 — Système Gestion Emplois du Temps UBMA",
        systemCode: "R2",
        keyHash: hashApiKey(process.env.R2_API_KEY || "patrex-r2-dev-key-2026"),
        keyPrefix: "patrex-r2",
        defaultUserId: uDeptInfo.id,
      },
      {
        name: "R6 — Plateforme Événements Scientifiques UBMA",
        systemCode: "R6",
        keyHash: hashApiKey(process.env.R6_API_KEY || "patrex-r6-dev-key-2026"),
        keyPrefix: "patrex-r6",
        defaultUserId: uFaculty.id,
      },
    ],
  });

  console.log(
    `[seed] Complete! UBMA 8 faculties + Central Rectorate (${allRooms.length} rooms), ${inventoryItemsCreated.length} R7 items, ${resCount} reservations, 10 tickets, 11 role accounts.`
  );
}

const isCli =
  typeof process !== "undefined" &&
  process.argv[1] &&
  /\/prisma\/seed(\.(ts|js|mjs|cjs))?$/.test(process.argv[1].replace(/\\/g, "/"));

if (isCli) {
  runSeed()
    .catch((e) => {
      console.error("[seed] Fatal error:", e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
