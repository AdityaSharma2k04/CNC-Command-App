import { config as loadEnv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import {
  DEFAULT_FACTORY_TIMEZONE,
  DEFAULT_PERMISSION_MATRIX,
  addDaysToIsoDate,
  getLocalDateTimeParts,
  parseGCode,
  resolveHourBucket,
} from '@cnc/shared';
import { createPrismaClient } from '../src/lib/db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, '../../../.env'), override: false });
loadEnv({ path: resolve(__dirname, '../.env'), override: false });

const { pool, prisma } = createPrismaClient();

const FACTORY_TZ = DEFAULT_FACTORY_TIMEZONE;

/**
 * Converts a local IST date ("YYYY-MM-DD") and clock time (HH, MM) to a UTC Date.
 */
function istToUtc(isoDate: string, hour: number, minute = 0): Date {
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return new Date(`${isoDate}T${hh}:${mm}:00+05:30`);
}

function getGCodeStats(content: string): { linesCount: number; sizeKb: number } {
  const parsed = parseGCode(content);
  if (parsed.warnings.length > 0 || parsed.cutMoveCount <= 0 || parsed.totalPathLength <= 0) {
    throw new Error(
      `Seed G-code failed validation: warnings=${parsed.warnings.length}, cutMoves=${parsed.cutMoveCount}, length=${parsed.totalPathLength}`,
    );
  }
  const bytes = Buffer.byteLength(content, 'utf8');
  return {
    linesCount: parsed.lineCount,
    sizeKb: Math.round((bytes / 1024) * 100) / 100,
  };
}

const GCODE_T4_ROUGH = [
  '%',
  'O1001 (TURBINE BLADE T-4 MAIN ROUGHING)',
  'G21 G17 G40 G49 G80 G90',
  'T06 M06 (FACE MILL 50MM)',
  'G54 G00 X-10 Y-10 Z25',
  'S12000 M03',
  'G00 X0 Y0 Z5',
  'G01 Z-2.5 F180',
  'G01 X120 Y0 F850',
  'G03 X135 Y15 I0 J15',
  'G01 X135 Y55',
  'G03 X120 Y70 I-15 J0',
  'G01 X20 Y70',
  'G02 X0 Y50 I0 J-20',
  'G01 X0 Y0',
  'G00 Z15',
  '(INNER AIRFOIL POCKET PASS)',
  'G00 X30 Y20 Z5',
  'G01 Z-5.0 F150',
  'G01 X95 Y20 F600',
  'G03 X105 Y35 I0 J15',
  'G01 X105 Y42',
  'G03 X95 Y52 I-10 J0',
  'G01 X35 Y52',
  'G03 X25 Y42 I0 J-10',
  'G01 X30 Y20',
  'G00 Z25',
  'M05',
  'M30',
  '%',
].join('\n');

const GCODE_CHARGE_RING = [
  '%',
  'O2002 (CHARGE RING FINISH CONTOUR)',
  'G21 G17 G40 G90',
  'T03 M06 (CNMG INSERT HOLDER)',
  'G54 G00 X0 Y0 Z20',
  'S3200 M03',
  '(OUTER RING Ø90MM)',
  'G00 X45 Y0 Z5',
  'G01 Z-1.2 F120',
  'G03 X45 Y0 I-45 J0 F420',
  'G00 Z5',
  '(INNER BORE Ø56MM)',
  'G00 X28 Y0 Z5',
  'G01 Z-1.2 F120',
  'G02 X28 Y0 I-28 J0 F380',
  'G00 Z5',
  '(MOUNTING EAR BOSS)',
  'G00 X-12 Y45 Z5',
  'G01 Z-2.0 F150',
  'G02 X12 Y45 I12 J0 F350',
  'G01 X12 Y35',
  'G01 X-12 Y35',
  'G01 X-12 Y45',
  'G00 Z25',
  'M05',
  'M30',
  '%',
].join('\n');

const GCODE_MANIFOLD = [
  '%',
  'O3003 (HYDRAULIC MANIFOLD OP2)',
  'G21 G17 G40 G80 G90',
  'T08 M06 (CARBIDE DRILL 8.5MM)',
  'G54 G00 X0 Y0 Z25',
  'S6500 M03',
  '(MAIN BLOCK PERIMETER)',
  'G00 X0 Y0 Z5',
  'G01 Z-3.0 F140',
  'G01 X150 Y0 F500',
  'G01 X150 Y90',
  'G01 X0 Y90',
  'G01 X0 Y0',
  'G00 Z10',
  '(PORT CAVITY 1)',
  'G00 X42 Y30 Z5',
  'G01 Z-6.0 F100',
  'G03 X42 Y30 I-12 J0 F320',
  'G00 Z10',
  '(PORT CAVITY 2)',
  'G00 X122 Y60 Z5',
  'G01 Z-6.0 F100',
  'G03 X122 Y60 I-12 J0 F320',
  'G00 Z10',
  '(OIL CHANNEL SLOT)',
  'G00 X42 Y45 Z5',
  'G01 Z-4.0 F120',
  'G01 X110 Y45 F400',
  'G02 X110 Y60 I0 J7.5',
  'G01 X42 Y60',
  'G02 X42 Y45 I0 J-7.5',
  'G00 Z25',
  'M05',
  'M30',
  '%',
].join('\n');

async function seed(): Promise<void> {
  const now = new Date();
  const today = getLocalDateTimeParts(now, FACTORY_TZ).localDate;
  const day = (offset: number): string => addDaysToIsoDate(today, offset);
  const shiftAStartToday = istToUtc(today, 6, 0);

  // =========================================================================
  // PASS 1 — Core tables without circular foreign keys
  // =========================================================================

  // 1. AccessPermission (32 rows from @cnc/shared)
  for (const row of DEFAULT_PERMISSION_MATRIX) {
    await prisma.accessPermission.upsert({
      where: { featureKey: row.featureKey },
      update: {
        label: row.label,
        admin: true,
        lead: row.lead,
        operator: row.operator,
      },
      create: {
        featureKey: row.featureKey,
        label: row.label,
        admin: true,
        lead: row.lead,
        operator: row.operator,
      },
    });
  }

  // 2. AppSetting
  await prisma.appSetting.upsert({
    where: { key: 'factoryName' },
    update: { value: 'CNC Command Workshop' },
    create: { key: 'factoryName', value: 'CNC Command Workshop' },
  });
  await prisma.appSetting.upsert({
    where: { key: 'timezone' },
    update: { value: FACTORY_TZ },
    create: { key: 'timezone', value: FACTORY_TZ },
  });

  // 3. Shifts (3)
  const shiftA = await prisma.shift.upsert({
    where: { name: 'Shift A' },
    update: { startTime: '06:00', endTime: '14:00', status: 'active' },
    create: {
      name: 'Shift A',
      startTime: '06:00',
      endTime: '14:00',
      status: 'active',
    },
  });
  const shiftB = await prisma.shift.upsert({
    where: { name: 'Shift B' },
    update: { startTime: '14:00', endTime: '22:00', status: 'active' },
    create: {
      name: 'Shift B',
      startTime: '14:00',
      endTime: '22:00',
      status: 'active',
    },
  });
  const nightShift = await prisma.shift.upsert({
    where: { name: 'Night Shift' },
    update: { startTime: '22:00', endTime: '06:00', status: 'active' },
    create: {
      name: 'Night Shift',
      startTime: '22:00',
      endTime: '06:00',
      status: 'active',
    },
  });

  // 4. Machines (3 — currentJobId & currentOperatorId initially null on create)
  const nextMaintenanceCnc01 = new Date(now.getTime() + 12 * 60 * 60 * 1000);
  const cnc01 = await prisma.machine.upsert({
    where: { machineCode: 'CNC-01' },
    update: {
      name: '5-Axis Milling Center',
      displayLabel: '5-AXIS MILLING',
      model: 'DMU 50',
      type: 'mill',
      maxRpm: 18000,
      workArea: '500x450x400mm',
      axes: 5,
      controller: 'Heidenhain iTNC 530',
      location: 'Bay A - Cell 1',
      nextMaintenanceAt: nextMaintenanceCnc01,
      errorCode: null,
      errorMessage: null,
      faultAcknowledged: false,
    },
    create: {
      machineCode: 'CNC-01',
      name: '5-Axis Milling Center',
      displayLabel: '5-AXIS MILLING',
      model: 'DMU 50',
      type: 'mill',
      status: 'running',
      maxRpm: 18000,
      workArea: '500x450x400mm',
      axes: 5,
      controller: 'Heidenhain iTNC 530',
      location: 'Bay A - Cell 1',
      currentJobId: null,
      currentOperatorId: null,
      nextMaintenanceAt: nextMaintenanceCnc01,
      errorCode: null,
      errorMessage: null,
      faultAcknowledged: false,
    },
  });

  const cnc02 = await prisma.machine.upsert({
    where: { machineCode: 'CNC-02' },
    update: {
      name: 'CNC Lathe',
      displayLabel: 'TURNING CELL',
      model: 'ST-30',
      type: 'lathe',
      status: 'setup',
      maxRpm: 4000,
      workArea: 'Ø300 x 600mm',
      axes: 3,
      controller: 'Fanuc 0i-TF',
      location: 'Bay A - Cell 2',
      errorCode: 'E-404',
      errorMessage: 'Spindle overload',
      faultAcknowledged: false,
    },
    create: {
      machineCode: 'CNC-02',
      name: 'CNC Lathe',
      displayLabel: 'TURNING CELL',
      model: 'ST-30',
      type: 'lathe',
      status: 'setup',
      maxRpm: 4000,
      workArea: 'Ø300 x 600mm',
      axes: 3,
      controller: 'Fanuc 0i-TF',
      location: 'Bay A - Cell 2',
      currentJobId: null,
      currentOperatorId: null,
      errorCode: 'E-404',
      errorMessage: 'Spindle overload',
      faultAcknowledged: false,
    },
  });

  const cnc03 = await prisma.machine.upsert({
    where: { machineCode: 'CNC-03' },
    update: {
      name: 'Vertical Machining Center',
      displayLabel: 'VMC HIGH-SPEED',
      model: 'VF-2SS',
      type: 'mill',
      status: 'idle',
      maxRpm: 12000,
      workArea: '762x406x508mm',
      axes: 3,
      controller: 'Haas NGC',
      location: 'Bay B - Cell 1',
      errorCode: null,
      errorMessage: null,
      faultAcknowledged: false,
    },
    create: {
      machineCode: 'CNC-03',
      name: 'Vertical Machining Center',
      displayLabel: 'VMC HIGH-SPEED',
      model: 'VF-2SS',
      type: 'mill',
      status: 'idle',
      maxRpm: 12000,
      workArea: '762x406x508mm',
      axes: 3,
      controller: 'Haas NGC',
      location: 'Bay B - Cell 1',
      currentJobId: null,
      currentOperatorId: null,
    },
  });

  // 5. Employees (4 — PINs bcrypt-hashed)
  const [pinHash4201, pinHash4202, pinHash4203, pinHash4204] = await Promise.all([
    bcrypt.hash('1234', 10),
    bcrypt.hash('2345', 10),
    bcrypt.hash('3456', 10),
    bcrypt.hash('4567', 10),
  ]);

  const op4201 = await prisma.employee.upsert({
    where: { employeeCode: 'OP-4201' },
    update: {
      fullName: 'Marcus Webb',
      jobTitle: 'Lead CNC Machinist',
      shiftId: shiftA.id,
      certification: 'Certified 5-Axis',
      hourlyRate: 42,
      overtimeRate: 63,
      status: 'on_site',
      clockInTime: shiftAStartToday,
      pinHash: pinHash4201,
      qrToken: 'qr-op-4201',
    },
    create: {
      employeeCode: 'OP-4201',
      fullName: 'Marcus Webb',
      jobTitle: 'Lead CNC Machinist',
      shiftId: shiftA.id,
      certification: 'Certified 5-Axis',
      hourlyRate: 42,
      overtimeRate: 63,
      status: 'on_site',
      assignedMachineId: null,
      clockInTime: shiftAStartToday,
      pinHash: pinHash4201,
      qrToken: 'qr-op-4201',
    },
  });

  const op4202 = await prisma.employee.upsert({
    where: { employeeCode: 'OP-4202' },
    update: {
      fullName: 'Priya Nair',
      jobTitle: 'Lathe Operator',
      shiftId: shiftB.id,
      certification: 'Certified Turning',
      hourlyRate: 34,
      overtimeRate: 51,
      status: 'absent',
      clockInTime: null,
      pinHash: pinHash4202,
      qrToken: 'qr-op-4202',
    },
    create: {
      employeeCode: 'OP-4202',
      fullName: 'Priya Nair',
      jobTitle: 'Lathe Operator',
      shiftId: shiftB.id,
      certification: 'Certified Turning',
      hourlyRate: 34,
      overtimeRate: 51,
      status: 'absent',
      assignedMachineId: null,
      pinHash: pinHash4202,
      qrToken: 'qr-op-4202',
    },
  });

  const op4203 = await prisma.employee.upsert({
    where: { employeeCode: 'OP-4203' },
    update: {
      fullName: 'Rajesh Verma',
      jobTitle: 'Maintenance Technician',
      shiftId: shiftA.id,
      certification: 'Certified Electrical/CNC',
      hourlyRate: 38,
      overtimeRate: 57,
      status: 'on_site',
      clockInTime: shiftAStartToday,
      pinHash: pinHash4203,
      qrToken: 'qr-op-4203',
    },
    create: {
      employeeCode: 'OP-4203',
      fullName: 'Rajesh Verma',
      jobTitle: 'Maintenance Technician',
      shiftId: shiftA.id,
      certification: 'Certified Electrical/CNC',
      hourlyRate: 38,
      overtimeRate: 57,
      status: 'on_site',
      assignedMachineId: null,
      clockInTime: shiftAStartToday,
      pinHash: pinHash4203,
      qrToken: 'qr-op-4203',
    },
  });

  const op4204 = await prisma.employee.upsert({
    where: { employeeCode: 'OP-4204' },
    update: {
      fullName: 'Vikram Singh',
      jobTitle: 'CNC Operator',
      shiftId: nightShift.id,
      certification: 'Certified Mill',
      hourlyRate: 32,
      overtimeRate: 48,
      status: 'absent',
      clockInTime: null,
      pinHash: pinHash4204,
      qrToken: 'qr-op-4204',
    },
    create: {
      employeeCode: 'OP-4204',
      fullName: 'Vikram Singh',
      jobTitle: 'CNC Operator',
      shiftId: nightShift.id,
      certification: 'Certified Mill',
      hourlyRate: 32,
      overtimeRate: 48,
      status: 'absent',
      assignedMachineId: null,
      pinHash: pinHash4204,
      qrToken: 'qr-op-4204',
    },
  });

  // ShiftAssignments (idempotent via [shiftId, employeeId])
  const assignments: Array<{
    shiftId: string;
    employeeId: string;
    machineId: string | null;
  }> = [
    { shiftId: shiftA.id, employeeId: op4201.id, machineId: cnc01.id },
    { shiftId: shiftB.id, employeeId: op4202.id, machineId: cnc02.id },
    { shiftId: shiftA.id, employeeId: op4203.id, machineId: null },
    { shiftId: nightShift.id, employeeId: op4204.id, machineId: cnc03.id },
  ];
  for (const a of assignments) {
    await prisma.shiftAssignment.upsert({
      where: {
        shiftId_employeeId: {
          shiftId: a.shiftId,
          employeeId: a.employeeId,
        },
      },
      update: { machineId: a.machineId },
      create: a,
    });
  }

  // 6. Users (3 — password Password@123, emailVerified: true)
  const passwordHash = await bcrypt.hash('Password@123', 10);
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@cnccommand.local' },
    update: {
      passwordHash,
      displayName: 'Workshop Admin',
      role: 'admin',
      status: 'active',
      emailVerified: true,
    },
    create: {
      email: 'admin@cnccommand.local',
      passwordHash,
      displayName: 'Workshop Admin',
      role: 'admin',
      status: 'active',
      emailVerified: true,
    },
  });

  const leadUser = await prisma.user.upsert({
    where: { email: 'lead@cnccommand.local' },
    update: {
      passwordHash,
      displayName: 'Shift Lead',
      role: 'lead',
      status: 'active',
      emailVerified: true,
    },
    create: {
      email: 'lead@cnccommand.local',
      passwordHash,
      displayName: 'Shift Lead',
      role: 'lead',
      status: 'active',
      emailVerified: true,
    },
  });

  const operatorUser = await prisma.user.upsert({
    where: { email: 'operator@cnccommand.local' },
    update: {
      passwordHash,
      displayName: 'Marcus Webb',
      role: 'operator',
      status: 'active',
      emailVerified: true,
      employeeId: op4201.id,
    },
    create: {
      email: 'operator@cnccommand.local',
      passwordHash,
      displayName: 'Marcus Webb',
      role: 'operator',
      status: 'active',
      emailVerified: true,
      employeeId: op4201.id,
    },
  });

  // 7. Parts (1 system + 3 production)
  const prtSysIdle = await prisma.part.upsert({
    where: { partNumber: 'PRT-SYS-IDLE' },
    update: {
      name: 'Standby / Unassigned Machine Time',
      isSystem: true,
    },
    create: {
      partNumber: 'PRT-SYS-IDLE',
      name: 'Standby / Unassigned Machine Time',
      category: 'System',
      isSystem: true,
    },
  });

  const prt1001 = await prisma.part.upsert({
    where: { partNumber: 'PRT-1001' },
    update: {
      name: 'Turbine Blade T-4',
      drawingNumber: 'DWG-T4-220',
      revision: 'Rev C',
      material: 'Titanium Ti-6Al-4V',
      cycleTimeMinutes: 12.5,
      setupTimeMinutes: 90,
      tolerance: '±0.005 mm',
      surfaceFinish: 'Ra 0.8',
      category: 'Aerospace',
      isSystem: false,
    },
    create: {
      partNumber: 'PRT-1001',
      name: 'Turbine Blade T-4',
      drawingNumber: 'DWG-T4-220',
      revision: 'Rev C',
      material: 'Titanium Ti-6Al-4V',
      cycleTimeMinutes: 12.5,
      setupTimeMinutes: 90,
      tolerance: '±0.005 mm',
      surfaceFinish: 'Ra 0.8',
      category: 'Aerospace',
      isSystem: false,
    },
  });

  const prt1002 = await prisma.part.upsert({
    where: { partNumber: 'PRT-1002' },
    update: {
      name: 'Charge Ring',
      drawingNumber: 'DWG-CR-118',
      revision: 'Rev A',
      material: 'Aluminum 6061-T6',
      cycleTimeMinutes: 4.2,
      setupTimeMinutes: 45,
      tolerance: '±0.05 mm',
      surfaceFinish: 'Ra 1.6',
      category: 'Housing',
      isSystem: false,
    },
    create: {
      partNumber: 'PRT-1002',
      name: 'Charge Ring',
      drawingNumber: 'DWG-CR-118',
      revision: 'Rev A',
      material: 'Aluminum 6061-T6',
      cycleTimeMinutes: 4.2,
      setupTimeMinutes: 45,
      tolerance: '±0.05 mm',
      surfaceFinish: 'Ra 1.6',
      category: 'Housing',
      isSystem: false,
    },
  });

  const prt1003 = await prisma.part.upsert({
    where: { partNumber: 'PRT-1003' },
    update: {
      name: 'Hydraulic Manifold',
      drawingNumber: 'DWG-HM-007',
      revision: 'Rev B',
      material: 'Stainless Steel 316',
      cycleTimeMinutes: 22,
      setupTimeMinutes: 120,
      tolerance: '±0.01 mm',
      surfaceFinish: 'Ra 0.4',
      category: 'Fluid Power',
      isSystem: false,
    },
    create: {
      partNumber: 'PRT-1003',
      name: 'Hydraulic Manifold',
      drawingNumber: 'DWG-HM-007',
      revision: 'Rev B',
      material: 'Stainless Steel 316',
      cycleTimeMinutes: 22,
      setupTimeMinutes: 120,
      tolerance: '±0.01 mm',
      surfaceFinish: 'Ra 0.4',
      category: 'Fluid Power',
      isSystem: false,
    },
  });

  // 8. Tools (4)
  const t06 = await prisma.tool.upsert({
    where: { toolCode: 'T06' },
    update: {
      name: 'Face Mill - 50mm',
      type: 'face_mill',
      diameter: '50mm',
      flutes: 5,
      material: 'carbide',
      coating: 'AlTiN',
      quantity: 4,
      status: 'available',
      location: 'Crib A-06',
      expectedLifeMinutes: 480,
      usedMinutes: 120,
    },
    create: {
      toolCode: 'T06',
      name: 'Face Mill - 50mm',
      type: 'face_mill',
      diameter: '50mm',
      flutes: 5,
      material: 'carbide',
      coating: 'AlTiN',
      quantity: 4,
      status: 'available',
      location: 'Crib A-06',
      expectedLifeMinutes: 480,
      usedMinutes: 120,
    },
  });

  const t11 = await prisma.tool.upsert({
    where: { toolCode: 'T11' },
    update: {
      name: 'Ball End Mill - 6mm',
      type: 'end_mill',
      diameter: '6mm',
      flutes: 4,
      material: 'carbide',
      coating: 'TiAlN',
      quantity: 6,
      status: 'available',
      location: 'Crib A-11',
      expectedLifeMinutes: 300,
      usedMinutes: 85,
    },
    create: {
      toolCode: 'T11',
      name: 'Ball End Mill - 6mm',
      type: 'end_mill',
      diameter: '6mm',
      flutes: 4,
      material: 'carbide',
      coating: 'TiAlN',
      quantity: 6,
      status: 'available',
      location: 'Crib A-11',
      expectedLifeMinutes: 300,
      usedMinutes: 85,
    },
  });

  const t03 = await prisma.tool.upsert({
    where: { toolCode: 'T03' },
    update: {
      name: 'CNMG Insert Holder',
      type: 'boring_bar',
      diameter: '20mm',
      material: 'indexable',
      coating: 'CVD',
      quantity: 2,
      status: 'worn',
      location: 'Crib B-03',
      expectedLifeMinutes: 240,
      usedMinutes: 220,
    },
    create: {
      toolCode: 'T03',
      name: 'CNMG Insert Holder',
      type: 'boring_bar',
      diameter: '20mm',
      material: 'indexable',
      coating: 'CVD',
      quantity: 2,
      status: 'worn',
      location: 'Crib B-03',
      expectedLifeMinutes: 240,
      usedMinutes: 220,
    },
  });

  await prisma.tool.upsert({
    where: { toolCode: 'T08' },
    update: {
      name: 'Carbide Drill - 8.5mm',
      type: 'drill',
      diameter: '8.5mm',
      flutes: 2,
      material: 'carbide',
      coating: 'TiN',
      quantity: 8,
      status: 'available',
      location: 'Crib A-08',
      expectedLifeMinutes: 360,
      usedMinutes: 60,
    },
    create: {
      toolCode: 'T08',
      name: 'Carbide Drill - 8.5mm',
      type: 'drill',
      diameter: '8.5mm',
      flutes: 2,
      material: 'carbide',
      coating: 'TiN',
      quantity: 8,
      status: 'available',
      location: 'Crib A-08',
      expectedLifeMinutes: 360,
      usedMinutes: 60,
    },
  });

  // 9. ToolTypes (3 — deterministic IDs for idempotency)
  await prisma.toolType.upsert({
    where: { id: 'seed-tt-external-turning' },
    update: {
      name: 'External Turning Tool',
      status: 'active',
      isoCode: 'ISO P',
      qty: 6,
      lowStockLevel: 2,
      diameter: '25mm',
      material: 'Carbide',
      shank: '25x25mm',
      direction: 'right_hand',
      radius: 'R0.8',
      inserts: [
        { code: 'TNMG 160408', shape: '60° triangle' },
        { code: 'VNMG 160404', shape: '35° diamond' },
      ],
      icon: 'wrench',
    },
    create: {
      id: 'seed-tt-external-turning',
      name: 'External Turning Tool',
      status: 'active',
      isoCode: 'ISO P',
      qty: 6,
      lowStockLevel: 2,
      diameter: '25mm',
      material: 'Carbide',
      shank: '25x25mm',
      direction: 'right_hand',
      radius: 'R0.8',
      inserts: [
        { code: 'TNMG 160408', shape: '60° triangle' },
        { code: 'VNMG 160404', shape: '35° diamond' },
      ],
      icon: 'wrench',
    },
  });

  await prisma.toolType.upsert({
    where: { id: 'seed-tt-square-shoulder' },
    update: {
      name: 'Square Shoulder Mill',
      status: 'maintenance',
      isoCode: 'ISO M',
      qty: 1,
      lowStockLevel: 2,
      diameter: '32mm',
      material: 'Carbide',
      shank: 'Weldon 25',
      direction: 'right_hand',
      radius: 'R0.8',
      inserts: [{ code: 'APKT 1604', shape: 'square' }],
      icon: 'disc',
    },
    create: {
      id: 'seed-tt-square-shoulder',
      name: 'Square Shoulder Mill',
      status: 'maintenance',
      isoCode: 'ISO M',
      qty: 1,
      lowStockLevel: 2,
      diameter: '32mm',
      material: 'Carbide',
      shank: 'Weldon 25',
      direction: 'right_hand',
      radius: 'R0.8',
      inserts: [{ code: 'APKT 1604', shape: 'square' }],
      icon: 'disc',
    },
  });

  await prisma.toolType.upsert({
    where: { id: 'seed-tt-threading-bar' },
    update: {
      name: 'Threading Bar',
      status: 'active',
      isoCode: 'ISO K',
      qty: 4,
      lowStockLevel: 2,
      diameter: '16mm',
      material: 'Carbide',
      shank: '16mm round',
      direction: 'right_hand',
      radius: 'R0.2',
      inserts: [{ code: '16ER AG60', shape: 'triangle' }],
      icon: 'settings',
    },
    create: {
      id: 'seed-tt-threading-bar',
      name: 'Threading Bar',
      status: 'active',
      isoCode: 'ISO K',
      qty: 4,
      lowStockLevel: 2,
      diameter: '16mm',
      material: 'Carbide',
      shank: '16mm round',
      direction: 'right_hand',
      radius: 'R0.2',
      inserts: [{ code: '16ER AG60', shape: 'triangle' }],
      icon: 'settings',
    },
  });

  // 10. Fasteners (3 — deterministic IDs for idempotency)
  await prisma.fastener.upsert({
    where: { id: 'seed-fst-m6-shcs' },
    update: {
      typeIdentifier: 'M6x20 SHCS',
      alloy: 'Alloy Steel 12.9',
      threadPitch: '1.0 mm',
      screwLength: '20 mm',
      qty: 120,
      lowStockLevel: 20,
      driveType: 'socket',
      spares: ['M6 Washer', 'M6 Spring Lock'],
      category: 'fastener',
    },
    create: {
      id: 'seed-fst-m6-shcs',
      typeIdentifier: 'M6x20 SHCS',
      alloy: 'Alloy Steel 12.9',
      threadPitch: '1.0 mm',
      screwLength: '20 mm',
      qty: 120,
      lowStockLevel: 20,
      driveType: 'socket',
      spares: ['M6 Washer', 'M6 Spring Lock'],
      category: 'fastener',
    },
  });

  await prisma.fastener.upsert({
    where: { id: 'seed-fst-m8-tslot' },
    update: {
      typeIdentifier: 'M8 T-Slot Nut',
      alloy: 'Hardened Steel',
      threadPitch: '1.25 mm',
      screwLength: '16 mm',
      qty: 3,
      lowStockLevel: 5,
      driveType: 'hex',
      spares: ['M8 Stud 75mm'],
      category: 'fastener',
    },
    create: {
      id: 'seed-fst-m8-tslot',
      typeIdentifier: 'M8 T-Slot Nut',
      alloy: 'Hardened Steel',
      threadPitch: '1.25 mm',
      screwLength: '16 mm',
      qty: 3,
      lowStockLevel: 5,
      driveType: 'hex',
      spares: ['M8 Stud 75mm'],
      category: 'fastener',
    },
  });

  await prisma.fastener.upsert({
    where: { id: 'seed-fst-coolant-filter' },
    update: {
      typeIdentifier: 'Coolant Filter 10µm',
      alloy: null,
      threadPitch: null,
      screwLength: null,
      qty: 2,
      lowStockLevel: 5,
      driveType: null,
      spares: ['Filter Gasket', 'Housing O-Ring'],
      category: 'misc',
    },
    create: {
      id: 'seed-fst-coolant-filter',
      typeIdentifier: 'Coolant Filter 10µm',
      qty: 2,
      lowStockLevel: 5,
      spares: ['Filter Gasket', 'Housing O-Ring'],
      category: 'misc',
    },
  });

  // 11. Materials (3)
  await prisma.material.upsert({
    where: { materialCode: 'MAT-TI64' },
    update: {
      name: 'Titanium Ti-6Al-4V Bar',
      grade: 'Grade 5',
      form: 'bar',
      dimensions: 'Ø80 x 500mm',
      quantityInStock: 12,
      unit: 'kg',
      reorderLevel: 15,
      location: 'Rack A-1',
      supplier: 'AeroMetal India',
      costPerUnit: 68,
    },
    create: {
      materialCode: 'MAT-TI64',
      name: 'Titanium Ti-6Al-4V Bar',
      grade: 'Grade 5',
      form: 'bar',
      dimensions: 'Ø80 x 500mm',
      quantityInStock: 12,
      unit: 'kg',
      reorderLevel: 15,
      location: 'Rack A-1',
      supplier: 'AeroMetal India',
      costPerUnit: 68,
    },
  });

  await prisma.material.upsert({
    where: { materialCode: 'MAT-AL6061' },
    update: {
      name: 'Aluminum 6061-T6 Plate',
      grade: '6061-T6',
      form: 'plate',
      dimensions: '300 x 300 x 25mm',
      quantityInStock: 85,
      unit: 'kg',
      reorderLevel: 20,
      location: 'Rack B-2',
      supplier: 'Hindalco Precision',
      costPerUnit: 9.5,
    },
    create: {
      materialCode: 'MAT-AL6061',
      name: 'Aluminum 6061-T6 Plate',
      grade: '6061-T6',
      form: 'plate',
      dimensions: '300 x 300 x 25mm',
      quantityInStock: 85,
      unit: 'kg',
      reorderLevel: 20,
      location: 'Rack B-2',
      supplier: 'Hindalco Precision',
      costPerUnit: 9.5,
    },
  });

  await prisma.material.upsert({
    where: { materialCode: 'MAT-SS316' },
    update: {
      name: 'Stainless Steel 316 Block',
      grade: '316L',
      form: 'block',
      dimensions: '150 x 150 x 100mm',
      quantityInStock: 42,
      unit: 'kg',
      reorderLevel: 15,
      location: 'Rack C-1',
      supplier: 'Jindal Alloy Supply',
      costPerUnit: 14.2,
    },
    create: {
      materialCode: 'MAT-SS316',
      name: 'Stainless Steel 316 Block',
      grade: '316L',
      form: 'block',
      dimensions: '150 x 150 x 100mm',
      quantityInStock: 42,
      unit: 'kg',
      reorderLevel: 15,
      location: 'Rack C-1',
      supplier: 'Jindal Alloy Supply',
      costPerUnit: 14.2,
    },
  });

  // 12. GCodeFiles (3 — validated via @cnc/shared parseGCode)
  const t4Stats = getGCodeStats(GCODE_T4_ROUGH);
  const chargeStats = getGCodeStats(GCODE_CHARGE_RING);
  const manifoldStats = getGCodeStats(GCODE_MANIFOLD);

  const gcT4 = await prisma.gCodeFile.upsert({
    where: {
      folder_fileName: {
        folder: '01_Production_Mill',
        fileName: 'T-4_MAIN_ROUGH.NC',
      },
    },
    update: {
      content: GCODE_T4_ROUGH,
      linesCount: t4Stats.linesCount,
      sizeKb: t4Stats.sizeKb,
      isActive: true,
    },
    create: {
      folder: '01_Production_Mill',
      fileName: 'T-4_MAIN_ROUGH.NC',
      content: GCODE_T4_ROUGH,
      linesCount: t4Stats.linesCount,
      sizeKb: t4Stats.sizeKb,
      isActive: true,
    },
  });

  const gcCharge = await prisma.gCodeFile.upsert({
    where: {
      folder_fileName: {
        folder: '01_Production_Mill',
        fileName: 'CHARGE_RING_FINISH.NC',
      },
    },
    update: {
      content: GCODE_CHARGE_RING,
      linesCount: chargeStats.linesCount,
      sizeKb: chargeStats.sizeKb,
      isActive: true,
    },
    create: {
      folder: '01_Production_Mill',
      fileName: 'CHARGE_RING_FINISH.NC',
      content: GCODE_CHARGE_RING,
      linesCount: chargeStats.linesCount,
      sizeKb: chargeStats.sizeKb,
      isActive: true,
    },
  });

  const gcManifold = await prisma.gCodeFile.upsert({
    where: {
      folder_fileName: {
        folder: '01_Production_Mill',
        fileName: 'MANIFOLD_ROUGH_OP2.NC',
      },
    },
    update: {
      content: GCODE_MANIFOLD,
      linesCount: manifoldStats.linesCount,
      sizeKb: manifoldStats.sizeKb,
      isActive: true,
    },
    create: {
      folder: '01_Production_Mill',
      fileName: 'MANIFOLD_ROUGH_OP2.NC',
      content: GCODE_MANIFOLD,
      linesCount: manifoldStats.linesCount,
      sizeKb: manifoldStats.sizeKb,
      isActive: true,
    },
  });

  // 13. Jobs (1 system + 3 production)
  await prisma.job.upsert({
    where: { jobNumber: 'J-IDLE' },
    update: {
      partId: prtSysIdle.id,
      partNumberSnapshot: 'PRT-SYS-IDLE',
      status: 'in_progress',
      isSystem: true,
    },
    create: {
      jobNumber: 'J-IDLE',
      partId: prtSysIdle.id,
      partNumberSnapshot: 'PRT-SYS-IDLE',
      quantity: 1,
      completedQuantity: 0,
      scrapQuantity: 0,
      status: 'in_progress',
      priority: 'low',
      dailyTarget: 1,
      dailyCompleted: 0,
      notes: 'System job for unassigned standby / downtime logging.',
      isSystem: true,
    },
  });

  const j1001 = await prisma.job.upsert({
    where: { jobNumber: 'J-1001' },
    update: {
      partId: prt1001.id,
      partNumberSnapshot: 'PRT-1001',
      quantity: 500,
      completedQuantity: 120,
      scrapQuantity: 3,
      machineId: cnc01.id,
      operatorId: op4201.id,
      shiftId: shiftA.id,
      gcodeFileId: gcT4.id,
      status: 'in_progress',
      priority: 'urgent',
      dueDate: istToUtc(day(7), 18, 0),
      startDate: istToUtc(day(-6), 6, 0),
      completedDate: null,
      customer: 'AeroThrust Dynamics',
      notes: 'Hold tight ±0.005mm profile tolerance on airfoil leading edge.',
      measurementUnit: 'MM',
      dailyTarget: 60,
      dailyCompleted: 42,
      tags: ['Fixture', 'Inspect'],
      isSystem: false,
    },
    create: {
      jobNumber: 'J-1001',
      partId: prt1001.id,
      partNumberSnapshot: 'PRT-1001',
      quantity: 500,
      completedQuantity: 120,
      scrapQuantity: 3,
      machineId: cnc01.id,
      operatorId: op4201.id,
      shiftId: shiftA.id,
      gcodeFileId: gcT4.id,
      status: 'in_progress',
      priority: 'urgent',
      dueDate: istToUtc(day(7), 18, 0),
      startDate: istToUtc(day(-6), 6, 0),
      customer: 'AeroThrust Dynamics',
      notes: 'Hold tight ±0.005mm profile tolerance on airfoil leading edge.',
      measurementUnit: 'MM',
      dailyTarget: 60,
      dailyCompleted: 42,
      tags: ['Fixture', 'Inspect'],
      isSystem: false,
    },
  });

  const j1002 = await prisma.job.upsert({
    where: { jobNumber: 'J-1002' },
    update: {
      partId: prt1002.id,
      partNumberSnapshot: 'PRT-1002',
      quantity: 300,
      completedQuantity: 0,
      scrapQuantity: 0,
      machineId: cnc02.id,
      operatorId: op4202.id,
      shiftId: shiftB.id,
      gcodeFileId: gcCharge.id,
      status: 'pending',
      priority: 'medium',
      dueDate: istToUtc(day(10), 18, 0),
      startDate: null,
      completedDate: null,
      customer: 'Volta Mobility',
      notes: 'Awaiting CNC-02 spindle fault clearance before first-article run.',
      measurementUnit: 'MM',
      dailyTarget: 50,
      dailyCompleted: 0,
      tags: ['Chucking'],
      isSystem: false,
    },
    create: {
      jobNumber: 'J-1002',
      partId: prt1002.id,
      partNumberSnapshot: 'PRT-1002',
      quantity: 300,
      completedQuantity: 0,
      scrapQuantity: 0,
      machineId: cnc02.id,
      operatorId: op4202.id,
      shiftId: shiftB.id,
      gcodeFileId: gcCharge.id,
      status: 'pending',
      priority: 'medium',
      dueDate: istToUtc(day(10), 18, 0),
      customer: 'Volta Mobility',
      notes: 'Awaiting CNC-02 spindle fault clearance before first-article run.',
      measurementUnit: 'MM',
      dailyTarget: 50,
      dailyCompleted: 0,
      tags: ['Chucking'],
      isSystem: false,
    },
  });

  const j1003 = await prisma.job.upsert({
    where: { jobNumber: 'J-1003' },
    update: {
      partId: prt1003.id,
      partNumberSnapshot: 'PRT-1003',
      quantity: 80,
      completedQuantity: 80,
      scrapQuantity: 1,
      machineId: cnc01.id,
      operatorId: op4201.id,
      shiftId: shiftA.id,
      gcodeFileId: gcManifold.id,
      status: 'completed',
      priority: 'high',
      dueDate: istToUtc(day(-1), 18, 0),
      startDate: istToUtc(day(-7), 6, 0),
      completedDate: istToUtc(day(-1), 18, 0),
      customer: 'HydroFlow Systems',
      notes: 'Final pressure test passed across all 80 units.',
      measurementUnit: 'MM',
      dailyTarget: 20,
      dailyCompleted: 20,
      tags: ['Fixture', 'Inspect', 'Chucking'],
      remarks: 'Delivered ahead of schedule; 1 minor burr scrap.',
      isSystem: false,
    },
    create: {
      jobNumber: 'J-1003',
      partId: prt1003.id,
      partNumberSnapshot: 'PRT-1003',
      quantity: 80,
      completedQuantity: 80,
      scrapQuantity: 1,
      machineId: cnc01.id,
      operatorId: op4201.id,
      shiftId: shiftA.id,
      gcodeFileId: gcManifold.id,
      status: 'completed',
      priority: 'high',
      dueDate: istToUtc(day(-1), 18, 0),
      startDate: istToUtc(day(-7), 6, 0),
      completedDate: istToUtc(day(-1), 18, 0),
      customer: 'HydroFlow Systems',
      notes: 'Final pressure test passed across all 80 units.',
      measurementUnit: 'MM',
      dailyTarget: 20,
      dailyCompleted: 20,
      tags: ['Fixture', 'Inspect', 'Chucking'],
      remarks: 'Delivered ahead of schedule; 1 minor burr scrap.',
      isSystem: false,
    },
  });

  // 14. JobTooling links (J-1001: T06 & T11; J-1002: T03)
  const jobToolingLinks: Array<{ jobId: string; toolId: string; notes: string }> = [
    { jobId: j1001.id, toolId: t06.id, notes: 'Datum facing pass' },
    { jobId: j1001.id, toolId: t11.id, notes: 'Airfoil finishing pass' },
    { jobId: j1002.id, toolId: t03.id, notes: 'OD roughing — inspect insert wear' },
  ];
  for (const link of jobToolingLinks) {
    await prisma.jobTooling.upsert({
      where: {
        jobId_toolId: {
          jobId: link.jobId,
          toolId: link.toolId,
        },
      },
      update: { notes: link.notes },
      create: link,
    });
  }

  // 15. Operations (sample routing steps per production job)
  const operations = [
    {
      jobId: j1001.id,
      sequence: 10,
      name: 'Rough Milling',
      description: '5-axis roughing pass using T06 face mill',
      machineType: 'mill' as const,
      machineId: cnc01.id,
      setupTimeMinutes: 45,
      cycleTimeMinutes: 7.5,
      status: 'in_progress' as const,
      operatorId: op4201.id,
      tooling: 'T06',
    },
    {
      jobId: j1001.id,
      sequence: 20,
      name: 'Blade Profile Finish',
      description: 'Finish contour using T11 ball end mill',
      machineType: 'mill' as const,
      machineId: cnc01.id,
      setupTimeMinutes: 45,
      cycleTimeMinutes: 5.0,
      status: 'pending' as const,
      operatorId: op4201.id,
      tooling: 'T11',
    },
    {
      jobId: j1002.id,
      sequence: 10,
      name: 'OD & Bore Turning',
      description: 'Finish outer ring and inner bore',
      machineType: 'lathe' as const,
      machineId: cnc02.id,
      setupTimeMinutes: 45,
      cycleTimeMinutes: 4.2,
      status: 'pending' as const,
      operatorId: op4202.id,
      tooling: 'T03',
    },
    {
      jobId: j1003.id,
      sequence: 10,
      name: 'Manifold Porting OP2',
      description: 'Machine port cavities and oil channel slot',
      machineType: 'mill' as const,
      machineId: cnc01.id,
      setupTimeMinutes: 120,
      cycleTimeMinutes: 22.0,
      status: 'completed' as const,
      operatorId: op4201.id,
      tooling: 'T08',
    },
  ];
  for (const op of operations) {
    await prisma.operation.upsert({
      where: {
        jobId_sequence: {
          jobId: op.jobId,
          sequence: op.sequence,
        },
      },
      update: op,
      create: op,
    });
  }

  // 16. ProductionLogs (EXACT sums per Spec Section 10 item 7)
  // J-1001: total good=120, total scrap=3, today good=42
  // J-1002: 0 logs
  // J-1003: total good=80, total scrap=1
  interface SeedLogDef {
    jobId: string;
    jobNumberSnapshot: string;
    machineId: string;
    operatorId: string;
    shift: { id: string; startTime: string; endTime: string; startHour: number };
    shiftDate: string;
    hourBucket: number;
    goodParts: number;
    scrapParts: number;
    scrapReason?: string;
    downtimeMinutes?: number;
    downtimeReason?: string;
    notes?: string;
  }

  const sA = { id: shiftA.id, startTime: '06:00', endTime: '14:00', startHour: 6 };
  const sB = { id: shiftB.id, startTime: '14:00', endTime: '22:00', startHour: 14 };

  const seedLogs: SeedLogDef[] = [
    // J-1001 historical (78 good, 2 scrap)
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: day(-6), hourBucket: 0, goodParts: 6, scrapParts: 0 },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: day(-6), hourBucket: 1, goodParts: 7, scrapParts: 1, scrapReason: 'Chatter mark' },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4202.id, shift: sB, shiftDate: day(-5), hourBucket: 0, goodParts: 8, scrapParts: 0 },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4202.id, shift: sB, shiftDate: day(-5), hourBucket: 1, goodParts: 6, scrapParts: 0, downtimeMinutes: 10, downtimeReason: 'Chip clear' },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: day(-4), hourBucket: 2, goodParts: 9, scrapParts: 0 },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: day(-4), hourBucket: 3, goodParts: 6, scrapParts: 1, scrapReason: 'Insert wear' },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4202.id, shift: sB, shiftDate: day(-2), hourBucket: 1, goodParts: 10, scrapParts: 0 },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4202.id, shift: sB, shiftDate: day(-2), hourBucket: 2, goodParts: 8, scrapParts: 0 },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: day(-1), hourBucket: 0, goodParts: 9, scrapParts: 0 },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: day(-1), hourBucket: 1, goodParts: 9, scrapParts: 0 },
    // J-1001 today (42 good, 1 scrap -> total 120 good, 3 scrap)
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: today, hourBucket: 0, goodParts: 12, scrapParts: 0, notes: 'First-article verified' },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: today, hourBucket: 1, goodParts: 10, scrapParts: 1, scrapReason: 'Thermal drift', downtimeMinutes: 8, downtimeReason: 'Tool offset check' },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: today, hourBucket: 2, goodParts: 11, scrapParts: 0 },
    { jobId: j1001.id, jobNumberSnapshot: 'J-1001', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: today, hourBucket: 3, goodParts: 9, scrapParts: 0 },

    // J-1003 historical (80 good, 1 scrap)
    { jobId: j1003.id, jobNumberSnapshot: 'J-1003', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: day(-7), hourBucket: 0, goodParts: 10, scrapParts: 0 },
    { jobId: j1003.id, jobNumberSnapshot: 'J-1003', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: day(-7), hourBucket: 1, goodParts: 10, scrapParts: 0 },
    { jobId: j1003.id, jobNumberSnapshot: 'J-1003', machineId: cnc01.id, operatorId: op4202.id, shift: sB, shiftDate: day(-6), hourBucket: 4, goodParts: 10, scrapParts: 0 },
    { jobId: j1003.id, jobNumberSnapshot: 'J-1003', machineId: cnc01.id, operatorId: op4202.id, shift: sB, shiftDate: day(-6), hourBucket: 5, goodParts: 10, scrapParts: 1, scrapReason: 'Burr on port' },
    { jobId: j1003.id, jobNumberSnapshot: 'J-1003', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: day(-3), hourBucket: 2, goodParts: 10, scrapParts: 0 },
    { jobId: j1003.id, jobNumberSnapshot: 'J-1003', machineId: cnc01.id, operatorId: op4201.id, shift: sA, shiftDate: day(-3), hourBucket: 3, goodParts: 10, scrapParts: 0 },
    { jobId: j1003.id, jobNumberSnapshot: 'J-1003', machineId: cnc01.id, operatorId: op4202.id, shift: sB, shiftDate: day(-1), hourBucket: 2, goodParts: 10, scrapParts: 0 },
    { jobId: j1003.id, jobNumberSnapshot: 'J-1003', machineId: cnc01.id, operatorId: op4202.id, shift: sB, shiftDate: day(-1), hourBucket: 3, goodParts: 10, scrapParts: 0 },
  ];

  for (const log of seedLogs) {
    const startHourLocal = log.shift.startHour + log.hourBucket;
    const startTime = istToUtc(log.shiftDate, startHourLocal, 0);
    const endTime = istToUtc(log.shiftDate, startHourLocal, 59);
    // Double-check each seeded timestamp resolves to the exact hourBucket in IST
    const resolvedBucket = resolveHourBucket(startTime, log.shift, FACTORY_TZ);
    if (resolvedBucket !== log.hourBucket) {
      throw new Error(
        `Seed log hourBucket mismatch: expected ${log.hourBucket}, got ${resolvedBucket}`,
      );
    }

    await prisma.productionLog.upsert({
      where: {
        machineId_jobId_shiftId_shiftDate_hourBucket_logType: {
          machineId: log.machineId,
          jobId: log.jobId,
          shiftId: log.shift.id,
          shiftDate: log.shiftDate,
          hourBucket: log.hourBucket,
          logType: 'production',
        },
      },
      update: {
        jobNumberSnapshot: log.jobNumberSnapshot,
        operatorId: log.operatorId,
        goodParts: log.goodParts,
        scrapParts: log.scrapParts,
        scrapReason: log.scrapReason ?? null,
        startTime,
        endTime,
        downtimeMinutes: log.downtimeMinutes ?? 0,
        downtimeReason: log.downtimeReason ?? null,
        notes: log.notes ?? null,
      },
      create: {
        machineId: log.machineId,
        jobId: log.jobId,
        jobNumberSnapshot: log.jobNumberSnapshot,
        operatorId: log.operatorId,
        shiftId: log.shift.id,
        shiftDate: log.shiftDate,
        hourBucket: log.hourBucket,
        goodParts: log.goodParts,
        scrapParts: log.scrapParts,
        scrapReason: log.scrapReason ?? null,
        startTime,
        endTime,
        downtimeMinutes: log.downtimeMinutes ?? 0,
        downtimeReason: log.downtimeReason ?? null,
        logType: 'production',
        notes: log.notes ?? null,
      },
    });
  }

  // 17. AttendanceRecords (historical + OPEN records for on_site employees OP-4201 & OP-4203)
  const attendanceSeeds = [
    {
      id: 'seed-att-hist-1',
      employeeId: op4201.id,
      shiftId: shiftA.id,
      shiftDate: day(-1),
      clockIn: istToUtc(day(-1), 6, 0),
      clockOut: istToUtc(day(-1), 14, 0),
      method: 'pin' as const,
      notes: 'Regular Shift A',
    },
    {
      id: 'seed-att-hist-2',
      employeeId: op4202.id,
      shiftId: shiftB.id,
      shiftDate: day(-1),
      clockIn: istToUtc(day(-1), 14, 0),
      clockOut: istToUtc(day(-1), 22, 0),
      method: 'qr' as const,
      notes: 'Regular Shift B',
    },
    {
      id: 'seed-att-hist-3',
      employeeId: op4203.id,
      shiftId: shiftA.id,
      shiftDate: day(-1),
      clockIn: istToUtc(day(-1), 6, 2),
      clockOut: istToUtc(day(-1), 14, 5),
      method: 'qr' as const,
      notes: 'PM inspection shift',
    },
    {
      id: 'seed-att-hist-4',
      employeeId: op4204.id,
      shiftId: nightShift.id,
      shiftDate: day(-2),
      clockIn: istToUtc(day(-2), 21, 55),
      clockOut: istToUtc(day(-1), 6, 0),
      method: 'pin' as const,
      notes: 'Overnight coverage',
    },
    // OPEN records for on_site employees (Spec Section 10 item 7)
    {
      id: 'seed-att-open-op-4201',
      employeeId: op4201.id,
      shiftId: shiftA.id,
      shiftDate: today,
      clockIn: shiftAStartToday,
      clockOut: null,
      method: 'pin' as const,
      notes: 'Clocked in for active Shift A',
    },
    {
      id: 'seed-att-open-op-4203',
      employeeId: op4203.id,
      shiftId: shiftA.id,
      shiftDate: today,
      clockIn: shiftAStartToday,
      clockOut: null,
      method: 'qr' as const,
      notes: 'On-site maintenance coverage',
    },
  ];
  for (const record of attendanceSeeds) {
    await prisma.attendanceRecord.upsert({
      where: { id: record.id },
      update: {
        employeeId: record.employeeId,
        shiftId: record.shiftId,
        shiftDate: record.shiftDate,
        clockIn: record.clockIn,
        clockOut: record.clockOut,
        method: record.method,
        notes: record.notes,
      },
      create: record,
    });
  }

  // 18. AlertMessages (including CNC-02 E-404 fault keyed by refId)
  await prisma.alertMessage.upsert({
    where: { refId: `fault:${cnc02.id}:E-404` },
    update: {
      title: 'CNC-02 Fault: E-404',
      body: 'Spindle overload detected on ST-30 Turning Cell.',
      priority: 'critical',
      machineId: cnc02.id,
      acknowledged: false,
      dismissed: false,
      assignedTechnicianId: op4203.id,
    },
    create: {
      refId: `fault:${cnc02.id}:E-404`,
      title: 'CNC-02 Fault: E-404',
      body: 'Spindle overload detected on ST-30 Turning Cell.',
      priority: 'critical',
      machineId: cnc02.id,
      isRead: false,
      acknowledged: false,
      dismissed: false,
      assignedTechnicianId: op4203.id,
    },
  });

  await prisma.alertMessage.upsert({
    where: { refId: `maint:${cnc01.id}:scheduled` },
    update: {
      title: 'CNC-01 Maintenance Due',
      body: '5-Axis Milling Center preventive maintenance due within 12 hours.',
      priority: 'warning',
      machineId: cnc01.id,
      lastMaintenance: istToUtc(day(-30), 8, 0),
    },
    create: {
      refId: `maint:${cnc01.id}:scheduled`,
      title: 'CNC-01 Maintenance Due',
      body: '5-Axis Milling Center preventive maintenance due within 12 hours.',
      priority: 'warning',
      machineId: cnc01.id,
      lastMaintenance: istToUtc(day(-30), 8, 0),
      isRead: false,
      acknowledged: false,
      dismissed: false,
    },
  });

  await prisma.alertMessage.upsert({
    where: { refId: 'stock:mat-ti64' },
    update: {
      title: 'Low Stock: MAT-TI64',
      body: 'Titanium Ti-6Al-4V Bar is at 12 kg (reorder level 15 kg).',
      priority: 'warning',
    },
    create: {
      refId: 'stock:mat-ti64',
      title: 'Low Stock: MAT-TI64',
      body: 'Titanium Ti-6Al-4V Bar is at 12 kg (reorder level 15 kg).',
      priority: 'warning',
      isRead: false,
      acknowledged: false,
      dismissed: false,
    },
  });

  // 19. PersonnelNotes
  await prisma.personnelNote.upsert({
    where: { id: 'seed-pnote-1' },
    update: {
      employeeId: op4201.id,
      category: 'certification',
      note: 'Renewed Heidenhain iTNC 530 5-axis certification through Q4.',
      authorId: adminUser.id,
      authorName: adminUser.displayName,
    },
    create: {
      id: 'seed-pnote-1',
      employeeId: op4201.id,
      category: 'certification',
      note: 'Renewed Heidenhain iTNC 530 5-axis certification through Q4.',
      authorId: adminUser.id,
      authorName: adminUser.displayName,
    },
  });

  await prisma.personnelNote.upsert({
    where: { id: 'seed-pnote-2' },
    update: {
      employeeId: op4203.id,
      category: 'general',
      note: 'Assigned to investigate CNC-02 E-404 spindle overload alarm.',
      authorId: leadUser.id,
      authorName: leadUser.displayName,
    },
    create: {
      id: 'seed-pnote-2',
      employeeId: op4203.id,
      category: 'general',
      note: 'Assigned to investigate CNC-02 E-404 spindle overload alarm.',
      authorId: leadUser.id,
      authorName: leadUser.displayName,
    },
  });

  // 20. ShiftHandoffNotes (24th table)
  await prisma.shiftHandoffNote.upsert({
    where: { id: 'seed-hnote-1' },
    update: {
      machineId: cnc01.id,
      shiftId: shiftA.id,
      shiftDate: today,
      authorId: operatorUser.id,
      authorName: operatorUser.displayName,
      employeeId: op4201.id,
      note: 'J-1001 running smoothly; re-check T06 insert edge after part #130.',
    },
    create: {
      id: 'seed-hnote-1',
      machineId: cnc01.id,
      shiftId: shiftA.id,
      shiftDate: today,
      authorId: operatorUser.id,
      authorName: operatorUser.displayName,
      employeeId: op4201.id,
      note: 'J-1001 running smoothly; re-check T06 insert edge after part #130.',
    },
  });

  await prisma.shiftHandoffNote.upsert({
    where: { id: 'seed-hnote-2' },
    update: {
      machineId: cnc02.id,
      shiftId: shiftB.id,
      shiftDate: day(-1),
      authorId: leadUser.id,
      authorName: leadUser.displayName,
      employeeId: op4202.id,
      note: 'Held J-1002 setup until maintenance clears E-404 spindle overload.',
    },
    create: {
      id: 'seed-hnote-2',
      machineId: cnc02.id,
      shiftId: shiftB.id,
      shiftDate: day(-1),
      authorId: leadUser.id,
      authorName: leadUser.displayName,
      employeeId: op4202.id,
      note: 'Held J-1002 setup until maintenance clears E-404 spindle overload.',
    },
  });

  // =========================================================================
  // PASS 2 — Resolve circular foreign keys
  // =========================================================================
  await prisma.machine.update({
    where: { id: cnc01.id },
    data: {
      currentJobId: j1001.id,
      currentOperatorId: op4201.id,
      status: 'running',
    },
  });

  await prisma.employee.update({
    where: { id: op4201.id },
    data: { assignedMachineId: cnc01.id },
  });

  await prisma.employee.update({
    where: { id: op4202.id },
    data: { assignedMachineId: cnc02.id },
  });

  // =========================================================================
  // Mathematical & consistency assertions
  // =========================================================================
  const j1001All = await prisma.productionLog.aggregate({
    where: { jobId: j1001.id },
    _sum: { goodParts: true, scrapParts: true },
  });
  const j1001Today = await prisma.productionLog.aggregate({
    where: { jobId: j1001.id, shiftDate: today },
    _sum: { goodParts: true },
  });
  const j1002Count = await prisma.productionLog.count({
    where: { jobId: j1002.id },
  });
  const j1003All = await prisma.productionLog.aggregate({
    where: { jobId: j1003.id },
    _sum: { goodParts: true, scrapParts: true },
  });

  const j1001Good = j1001All._sum.goodParts ?? 0;
  const j1001Scrap = j1001All._sum.scrapParts ?? 0;
  const j1001TodayGood = j1001Today._sum.goodParts ?? 0;
  const j1003Good = j1003All._sum.goodParts ?? 0;
  const j1003Scrap = j1003All._sum.scrapParts ?? 0;

  if (j1001Good !== 120 || j1001Scrap !== 3 || j1001TodayGood !== 42) {
    throw new Error(
      `SEED_ASSERTION_FAILED: J-1001 expected 120/3/42 today, got ${j1001Good}/${j1001Scrap}/${j1001TodayGood}`,
    );
  }
  if (j1002Count !== 0) {
    throw new Error(
      `SEED_ASSERTION_FAILED: J-1002 expected 0 logs, got ${j1002Count}`,
    );
  }
  if (j1003Good !== 80 || j1003Scrap !== 1) {
    throw new Error(
      `SEED_ASSERTION_FAILED: J-1003 expected 80/1, got ${j1003Good}/${j1003Scrap}`,
    );
  }

  const openOp4201 = await prisma.attendanceRecord.count({
    where: { employeeId: op4201.id, clockOut: null },
  });
  const openOp4203 = await prisma.attendanceRecord.count({
    where: { employeeId: op4203.id, clockOut: null },
  });
  if (openOp4201 !== 1 || openOp4203 !== 1) {
    throw new Error(
      `SEED_ASSERTION_FAILED: Expected 1 open attendance record each for OP-4201 and OP-4203, got ${openOp4201} and ${openOp4203}`,
    );
  }

  // Summary of exact row counts across all 24 tables
  const counts = {
    User: await prisma.user.count(),
    RefreshToken: await prisma.refreshToken.count(),
    EmailOtp: await prisma.emailOtp.count(),
    Shift: await prisma.shift.count(),
    Employee: await prisma.employee.count(),
    ShiftAssignment: await prisma.shiftAssignment.count(),
    Machine: await prisma.machine.count(),
    Part: await prisma.part.count(),
    GCodeFile: await prisma.gCodeFile.count(),
    Job: await prisma.job.count(),
    JobTooling: await prisma.jobTooling.count(),
    Operation: await prisma.operation.count(),
    ProductionLog: await prisma.productionLog.count(),
    Tool: await prisma.tool.count(),
    ToolType: await prisma.toolType.count(),
    Fastener: await prisma.fastener.count(),
    Material: await prisma.material.count(),
    AttendanceRecord: await prisma.attendanceRecord.count(),
    GalleryImage: await prisma.galleryImage.count(),
    AlertMessage: await prisma.alertMessage.count(),
    PersonnelNote: await prisma.personnelNote.count(),
    AccessPermission: await prisma.accessPermission.count(),
    AppSetting: await prisma.appSetting.count(),
    ShiftHandoffNote: await prisma.shiftHandoffNote.count(),
  };

  console.log('Seed completed cleanly (two-pass idempotent).');
  console.log(
    `Verified sums: J-1001=${j1001Good}/${j1001Scrap}/${j1001TodayGood} today | J-1002 logs=${j1002Count} | J-1003=${j1003Good}/${j1003Scrap}`,
  );
  console.log('Table row counts:');
  for (const [table, count] of Object.entries(counts)) {
    console.log(`  ${table}: ${count}`);
  }
}

try {
  await seed();
} catch (error) {
  console.error('Seed failed:', error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
  await pool.end();
}
