import type {
  AccessPermissionDto,
  ActingEmployeeSummary,
  AlertPriority,
  AttendanceMethod,
  AuthUserDto,
  EmployeeDto,
  EmployeeStatus,
  FactorySettingsDto,
  FeatureKey,
  FastenerDto,
  GalleryImageDto,
  GCodeFileDto,
  JobStatus,
  JobToolingResolved,
  LogType,
  MachineStatus,
  MachineType,
  MaterialDto,
  MeasurementUnit,
  NoteCategory,
  OperationMachineType,
  OperationStatus,
  PartDto,
  Priority,
  ShiftDto,
  ShiftHourHeader,
  ToolDto,
  ToolTypeDto,
  UserRole,
  UserStatus,
} from '@cnc/shared';

export interface AuthMePayload {
  user: AuthUserDto;
  actingEmployee: ActingEmployeeSummary | null;
  permissions: Record<FeatureKey, boolean>;
}

export interface DashboardMaintenanceItem {
  machineId: string;
  machineCode: string;
  name: string;
  nextMaintenanceAt: string | null;
  overdue: boolean;
}

export interface DashboardAlertItem {
  id: string;
  title: string;
  body: string;
  priority: AlertPriority;
  machineId: string | null;
  refId: string | null;
  acknowledged: boolean;
  dismissed: boolean;
}

export interface DashboardFleetCard {
  id: string;
  machineCode: string;
  name: string;
  displayLabel: string | null;
  type: MachineType;
  status: MachineStatus;
  errorCode: string | null;
  errorMessage: string | null;
  faultAcknowledged: boolean;
  currentOperator: {
    id: string;
    employeeCode: string;
    fullName: string;
  } | null;
  activeJob: {
    id: string;
    jobNumber: string;
    partName: string;
    partNumber: string;
    quantity: number;
    completedQuantity: number;
    scrapQuantity: number;
    dailyTarget: number;
    dailyCompleted: number;
  } | null;
  hourlyOutput: number[];
}

export interface DashboardResponse {
  date: string;
  timezone: string;
  activeShiftsCount: number;
  activeShift: {
    id: string;
    name: string;
    startTime: string;
    endTime: string;
    shiftDate: string;
    hourHeaders: ShiftHourHeader[];
  } | null;
  kpis: {
    goodParts: number;
    scrapParts: number;
    totalParts: number;
    qualityYield: number;
    targetAttainment: number;
    oee: number;
    availabilityPercent: number;
    performancePercent: number;
    qualityPercent: number;
    runningMachines: number;
    totalMachines: number;
  };
  alerts: {
    maintenanceDue: DashboardMaintenanceItem[];
    criticalFaults: DashboardAlertItem[];
  };
  fleet: DashboardFleetCard[];
}

export interface MachineWithRelations {
  id: string;
  machineCode: string;
  name: string;
  displayLabel: string | null;
  model: string | null;
  type: MachineType;
  status: MachineStatus;
  maxRpm: number | null;
  workArea: string | null;
  axes: number | null;
  controller: string | null;
  location: string | null;
  currentJobId: string | null;
  currentOperatorId: string | null;
  nextMaintenanceAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  faultAcknowledged: boolean;
  currentJob?: {
    id: string;
    jobNumber: string;
    partNumberSnapshot: string;
    part?: {
      id: string;
      partNumber: string;
      name: string;
      cycleTimeMinutes: number | null;
    };
  } | null;
  currentOperator?: {
    id: string;
    employeeCode: string;
    fullName: string;
    status: EmployeeStatus;
  } | null;
}

export interface FleetSummaryResponse {
  totalMachines: number;
  runningCount: number;
  idleCount: number;
  setupCount: number;
  maintenanceCount: number;
  offlineCount: number;
  activeFaultCount: number;
  upcomingMaintenanceCount: number;
}

export interface RosterEmployee {
  id: string;
  employeeCode: string;
  fullName: string;
  shiftId: string | null;
  status: EmployeeStatus;
}

export interface AlertsListResponse {
  alerts: DashboardAlertItem[];
  unreadCount: number;
}

export interface JobOperationDto {
  id: string;
  jobId: string;
  sequence: number;
  name: string;
  description: string | null;
  machineType: OperationMachineType;
  machineId: string | null;
  setupTimeMinutes: number | null;
  cycleTimeMinutes: number | null;
  status: OperationStatus;
  operatorId: string | null;
  tooling: string | null;
}

export interface JobWithRelations {
  id: string;
  jobNumber: string;
  partId: string;
  partNumberSnapshot: string;
  quantity: number;
  completedQuantity: number;
  scrapQuantity: number;
  machineId: string | null;
  operatorId: string | null;
  shiftId: string | null;
  gcodeFileId: string | null;
  status: JobStatus;
  priority: Priority;
  dueDate: string | null;
  startDate: string | null;
  completedDate: string | null;
  customer: string | null;
  notes: string | null;
  measurementUnit: MeasurementUnit;
  dailyTarget: number;
  dailyCompleted: number;
  tags: string[];
  remarks: string | null;
  isSystem: boolean;
  part: PartDto;
  machine: {
    id: string;
    machineCode: string;
    name: string;
    status: MachineStatus;
    currentJobId: string | null;
    currentOperatorId: string | null;
  } | null;
  operator: {
    id: string;
    employeeCode: string;
    fullName: string;
    status: EmployeeStatus;
    assignedMachineId: string | null;
  } | null;
  shift: {
    id: string;
    name: string;
    startTime: string;
    endTime: string;
  } | null;
  gcodeFile: {
    id: string;
    fileName: string;
    folder: string;
    linesCount: number;
    sizeKb: number;
  } | null;
  tooling: JobToolingResolved[];
  operations: JobOperationDto[];
}

export interface GCodeListResponse {
  files: GCodeFileDto[];
  folders: Record<string, GCodeFileDto[]>;
}

export interface TimelineLogItem {
  id: string;
  jobId: string;
  jobNumberSnapshot: string;
  operatorId: string | null;
  machineId: string;
  shiftId: string;
  shiftDate: string;
  hourBucket: number;
  goodParts: number;
  scrapParts: number;
  scrapReason: string | null;
  downtimeMinutes: number;
  downtimeReason: string | null;
  logType: LogType;
  notes: string | null;
  job: {
    id: string;
    jobNumber: string;
    isSystem: boolean;
    part: {
      id: string;
      name: string;
      partNumber: string;
    };
  };
  operator: {
    id: string;
    employeeCode: string;
    fullName: string;
  } | null;
}

export interface TimelineRowDto {
  machine: {
    id: string;
    machineCode: string;
    name: string;
    status: MachineStatus;
    currentJobId: string | null;
    currentJob: {
      id: string;
      jobNumber: string;
      partNumberSnapshot: string;
      part: {
        id: string;
        name: string;
        partNumber: string;
      };
    } | null;
    currentOperator: {
      id: string;
      employeeCode: string;
      fullName: string;
    } | null;
  };
  buckets: Array<{
    hourBucket: number;
    logs: TimelineLogItem[];
  }>;
}

export interface TimelineResponse {
  shift: ShiftDto;
  shiftDate: string;
  timezone: string;
  hourHeaders: ShiftHourHeader[];
  qualityYield: number;
  goodTotal: number;
  scrapTotal: number;
  rows: TimelineRowDto[];
}

export interface InventoryAlertItem {
  id: string;
  itemType: 'tool_type' | 'fastener' | 'misc' | 'material';
  name: string;
  code: string | null;
  qty: number;
  threshold: number;
  unit?: string;
}

export interface InventoryAlertsResponse {
  toolTypes: InventoryAlertItem[];
  fasteners: InventoryAlertItem[];
  materials: InventoryAlertItem[];
  totalCount: number;
}

export interface PresentOperatorItem {
  id: string;
  employeeCode: string;
  fullName: string;
  jobTitle: string;
  shiftId: string | null;
  status: EmployeeStatus;
  clockInTime: string | null;
  assignedMachineId: string | null;
  photoPath: string | null;
  resolvedPhotoUrl: string | null;
}

export interface AttendanceSummaryResponse {
  date: string;
  timezone: string;
  activeShift: {
    id: string;
    name: string;
    startTime: string;
    endTime: string;
    shiftDate: string;
  } | null;
  counts: {
    total: number;
    onSite: number;
    clockedOut: number;
    absent: number;
  };
  presentOperators: PresentOperatorItem[];
}

export interface AttendanceRecordWithRelations {
  id: string;
  employeeId: string;
  shiftId: string;
  shiftDate: string;
  clockIn: string;
  clockOut: string | null;
  method: AttendanceMethod;
  notes: string | null;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    jobTitle: string;
  };
  shift: {
    id: string;
    name: string;
    startTime: string;
    endTime: string;
  };
}

export interface ShiftWithAssignments extends ShiftDto {
  shiftAssignments: Array<{
    id: string;
    shiftId: string;
    employeeId: string;
    machineId: string | null;
    employee: {
      id: string;
      employeeCode: string;
      fullName: string;
      status: EmployeeStatus;
    };
    machine: {
      id: string;
      machineCode: string;
      name: string;
    } | null;
  }>;
}

export interface GalleryImageWithMachine extends GalleryImageDto {
  createdAt?: string;
  machine: {
    id: string;
    machineCode: string;
    name: string;
  } | null;
}

export interface JobHistoryResponse {
  items: JobWithRelations[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ProductionLogRowDto {
  machineId: string;
  machineCode: string;
  machineName: string;
  status: MachineStatus;
  shiftDate: string;
  shiftId: string;
  shiftName: string;
  activePart: string | null;
  cycleTimeMinutes: number | null;
  operatorName: string | null;
  dailyTarget: number;
  shiftTarget: number;
  totalGood: number;
  totalScrap: number;
  downtimeMinutes: number;
  efficiency: number;
  hourlyBuckets: number[];
}

export interface ProductionLogsResponse {
  rows: ProductionLogRowDto[];
  logs: Array<{
    id: string;
    machineId: string;
    shiftDate: string;
    shiftId: string;
    hourBucket: number;
    goodParts: number;
    scrapParts: number;
    downtimeMinutes: number;
    logType: LogType;
  }>;
}

export interface ProductionLogAnalyticsResponse {
  shiftComparison: Array<{
    shiftId: string;
    shiftName: string;
    goodParts: number;
    scrapParts: number;
  }>;
  hourlyBreakdown: Array<{
    hour: string;
    hourBucket: number;
    goodParts: number;
    scrapParts: number;
    downtimeMinutes: number;
  }>;
}

export interface ShiftHandoffNoteWithRelations {
  id: string;
  machineId: string | null;
  shiftId: string;
  shiftDate: string;
  authorId: string;
  authorName: string;
  employeeId: string | null;
  note: string;
  createdAt: string;
  machine: { id: string; machineCode: string; name: string } | null;
  shift: { id: string; name: string };
  employee: { id: string; employeeCode: string; fullName: string } | null;
}

export interface MonthlyReportResponse {
  from: string;
  to: string;
  kpis: {
    goodParts: number;
    scrapParts: number;
    qualityYield: number;
    targetAttainment: number;
    availabilityPercent: number;
    performancePercent: number;
    qualityPercent: number;
    oeePercent: number;
  };
  machineBreakdown: Array<{
    machineId: string;
    machineCode: string;
    name: string;
    produced: number;
    scrap: number;
    target: number;
    efficiency: number;
    qualityYield: number;
    downtimeMinutes: number;
  }>;
  dailyYieldTrend: Array<{
    date: string;
    goodParts: number;
    scrapParts: number;
    qualityYield: number;
  }>;
  operatorAttendance: Array<{
    employeeId: string;
    employeeCode: string;
    fullName: string;
    jobTitle: string;
    shiftsLogged: number;
    totalMinutes: number;
  }>;
}

export interface ShiftComparisonResponse {
  from: string;
  to: string;
  shifts: Array<{
    shiftId: string;
    shiftName: string;
    startTime: string;
    endTime: string;
    goodParts: number;
    scrapParts: number;
    target: number;
    efficiency: number;
    qualityYield: number;
    downtimeMinutes: number;
  }>;
}

export interface AlertItemWithRelations extends DashboardAlertItem {
  lastMaintenance?: string | null;
  isRead: boolean;
  createdAt?: string;
  assignedTechnicianId: string | null;
  machine?: { id: string; machineCode: string; name: string } | null;
  assignedTechnician?: {
    id: string;
    employeeCode: string;
    fullName: string;
  } | null;
}

export interface AlertsDetailResponse {
  alerts: AlertItemWithRelations[];
  unreadCount: number;
}

export interface PersonnelNoteWithEmployee {
  id: string;
  employeeId: string;
  category: NoteCategory;
  note: string;
  authorId: string;
  authorName: string;
  createdAt: string;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
  };
}

export interface SettingsUserDto {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  emailVerified: boolean;
  employeeId: string | null;
  createdAt: string;
  updatedAt: string;
  employee?: {
    id: string;
    employeeCode: string;
    fullName: string;
    shiftId: string | null;
    assignedMachineId: string | null;
  } | null;
}

export type {
  AccessPermissionDto,
  EmployeeDto,
  FactorySettingsDto,
  NoteCategory,
  PartDto,
  ShiftDto,
  ToolDto,
  ToolTypeDto,
  FastenerDto,
  MaterialDto,
  GCodeFileDto,
  UserRole,
  UserStatus,
};
