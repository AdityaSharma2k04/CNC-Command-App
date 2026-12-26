-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('admin', 'lead', 'operator');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('active', 'inactive');

-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('register', 'reset_password');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('pending', 'in_progress', 'completed', 'on_hold', 'cancelled');

-- CreateEnum
CREATE TYPE "Priority" AS ENUM ('low', 'medium', 'high', 'urgent');

-- CreateEnum
CREATE TYPE "MachineType" AS ENUM ('lathe', 'mill', 'router', 'grinder', 'edm', 'laser', 'press_brake', 'other');

-- CreateEnum
CREATE TYPE "OperationMachineType" AS ENUM ('lathe', 'mill', 'router', 'grinder', 'edm', 'laser', 'press_brake', 'manual', 'other');

-- CreateEnum
CREATE TYPE "MachineStatus" AS ENUM ('running', 'idle', 'maintenance', 'offline', 'setup');

-- CreateEnum
CREATE TYPE "OperationStatus" AS ENUM ('pending', 'in_progress', 'completed', 'skipped');

-- CreateEnum
CREATE TYPE "LogType" AS ENUM ('production', 'setup', 'downtime', 'inspection');

-- CreateEnum
CREATE TYPE "ToolCategory" AS ENUM ('end_mill', 'face_mill', 'drill', 'tap', 'reamer', 'insert', 'boring_bar', 'chamfer', 'thread_mill', 'probe', 'fixture', 'other');

-- CreateEnum
CREATE TYPE "ToolMaterial" AS ENUM ('hss', 'carbide', 'cobalt', 'ceramic', 'diamond', 'indexable');

-- CreateEnum
CREATE TYPE "ToolStatus" AS ENUM ('available', 'in_use', 'worn', 'broken', 'sharpening');

-- CreateEnum
CREATE TYPE "ToolTypeStatus" AS ENUM ('active', 'standby', 'maintenance');

-- CreateEnum
CREATE TYPE "ToolDirection" AS ENUM ('left_hand', 'right_hand', 'center');

-- CreateEnum
CREATE TYPE "FastenerDriveType" AS ENUM ('hex', 'socket', 'button', 'torx');

-- CreateEnum
CREATE TYPE "FastenerCategory" AS ENUM ('fastener', 'misc');

-- CreateEnum
CREATE TYPE "MaterialForm" AS ENUM ('bar', 'sheet', 'plate', 'tube', 'block', 'rod', 'wire', 'other');

-- CreateEnum
CREATE TYPE "MaterialUnit" AS ENUM ('kg', 'meter', 'piece', 'sheet', 'liter');

-- CreateEnum
CREATE TYPE "EmployeeStatus" AS ENUM ('on_site', 'clocked_out', 'absent');

-- CreateEnum
CREATE TYPE "ShiftStatus" AS ENUM ('active', 'inactive');

-- CreateEnum
CREATE TYPE "AttendanceMethod" AS ENUM ('pin', 'qr', 'supervisor');

-- CreateEnum
CREATE TYPE "AlertPriority" AS ENUM ('warning', 'critical', 'info');

-- CreateEnum
CREATE TYPE "NoteCategory" AS ENUM ('general', 'certification', 'incident', 'performance_review');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'operator',
    "status" "UserStatus" NOT NULL DEFAULT 'active',
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "employeeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailOtp" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailOtp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shift" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "status" "ShiftStatus" NOT NULL DEFAULT 'active',

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Employee" (
    "id" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "jobTitle" TEXT NOT NULL,
    "shiftId" TEXT,
    "certification" TEXT,
    "hourlyRate" DOUBLE PRECISION,
    "overtimeRate" DOUBLE PRECISION,
    "status" "EmployeeStatus" NOT NULL DEFAULT 'absent',
    "assignedMachineId" TEXT,
    "clockInTime" TIMESTAMP(3),
    "photoPath" TEXT,
    "pinHash" TEXT,
    "qrToken" TEXT NOT NULL,

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShiftAssignment" (
    "id" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "machineId" TEXT,

    CONSTRAINT "ShiftAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Machine" (
    "id" TEXT NOT NULL,
    "machineCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "displayLabel" TEXT,
    "model" TEXT,
    "type" "MachineType" NOT NULL,
    "status" "MachineStatus" NOT NULL DEFAULT 'idle',
    "maxRpm" INTEGER,
    "workArea" TEXT,
    "axes" INTEGER,
    "controller" TEXT,
    "location" TEXT,
    "currentJobId" TEXT,
    "currentOperatorId" TEXT,
    "nextMaintenanceAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "faultAcknowledged" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Machine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Part" (
    "id" TEXT NOT NULL,
    "partNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "drawingNumber" TEXT,
    "revision" TEXT,
    "material" TEXT,
    "cycleTimeMinutes" DOUBLE PRECISION,
    "setupTimeMinutes" DOUBLE PRECISION,
    "tolerance" TEXT,
    "surfaceFinish" TEXT,
    "category" TEXT,
    "drawingPath" TEXT,
    "galleryPaths" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isSystem" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Part_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GCodeFile" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "folder" TEXT NOT NULL DEFAULT '01_Production_Mill',
    "content" TEXT NOT NULL,
    "linesCount" INTEGER NOT NULL,
    "sizeKb" DOUBLE PRECISION NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "GCodeFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
    "jobNumber" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "partNumberSnapshot" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "completedQuantity" INTEGER NOT NULL DEFAULT 0,
    "scrapQuantity" INTEGER NOT NULL DEFAULT 0,
    "machineId" TEXT,
    "operatorId" TEXT,
    "shiftId" TEXT,
    "gcodeFileId" TEXT,
    "status" "JobStatus" NOT NULL DEFAULT 'pending',
    "priority" "Priority" NOT NULL DEFAULT 'medium',
    "dueDate" TIMESTAMP(3),
    "startDate" TIMESTAMP(3),
    "completedDate" TIMESTAMP(3),
    "customer" TEXT,
    "notes" TEXT,
    "measurementUnit" TEXT NOT NULL DEFAULT 'MM',
    "dailyTarget" INTEGER NOT NULL DEFAULT 120,
    "dailyCompleted" INTEGER NOT NULL DEFAULT 0,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "remarks" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobTooling" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "notes" TEXT,

    CONSTRAINT "JobTooling_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Operation" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "machineType" "OperationMachineType" NOT NULL,
    "machineId" TEXT,
    "setupTimeMinutes" DOUBLE PRECISION,
    "cycleTimeMinutes" DOUBLE PRECISION,
    "status" "OperationStatus" NOT NULL DEFAULT 'pending',
    "operatorId" TEXT,
    "tooling" TEXT,

    CONSTRAINT "Operation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionLog" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "jobNumberSnapshot" TEXT NOT NULL,
    "operatorId" TEXT,
    "machineId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "operationId" TEXT,
    "shiftDate" TEXT NOT NULL,
    "hourBucket" INTEGER NOT NULL,
    "goodParts" INTEGER NOT NULL DEFAULT 0,
    "scrapParts" INTEGER NOT NULL DEFAULT 0,
    "scrapReason" TEXT,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3),
    "downtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "downtimeReason" TEXT,
    "logType" "LogType" NOT NULL DEFAULT 'production',
    "notes" TEXT,

    CONSTRAINT "ProductionLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tool" (
    "id" TEXT NOT NULL,
    "toolCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ToolCategory" NOT NULL,
    "diameter" TEXT,
    "flutes" INTEGER,
    "material" "ToolMaterial" NOT NULL,
    "coating" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "status" "ToolStatus" NOT NULL DEFAULT 'available',
    "location" TEXT,
    "expectedLifeMinutes" INTEGER,
    "usedMinutes" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Tool_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ToolType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "ToolTypeStatus" NOT NULL DEFAULT 'active',
    "isoCode" TEXT,
    "qty" INTEGER NOT NULL DEFAULT 0,
    "diameter" TEXT,
    "material" TEXT,
    "lowStockLevel" INTEGER NOT NULL DEFAULT 2,
    "inserts" JSONB NOT NULL DEFAULT '[]',
    "shank" TEXT,
    "direction" "ToolDirection",
    "radius" TEXT,
    "icon" TEXT NOT NULL DEFAULT 'wrench',

    CONSTRAINT "ToolType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Fastener" (
    "id" TEXT NOT NULL,
    "typeIdentifier" TEXT NOT NULL,
    "alloy" TEXT,
    "threadPitch" TEXT,
    "screwLength" TEXT,
    "qty" INTEGER NOT NULL DEFAULT 0,
    "driveType" "FastenerDriveType",
    "spares" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "category" "FastenerCategory" NOT NULL DEFAULT 'fastener',
    "lowStockLevel" INTEGER NOT NULL DEFAULT 5,

    CONSTRAINT "Fastener_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Material" (
    "id" TEXT NOT NULL,
    "materialCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "grade" TEXT,
    "form" "MaterialForm" NOT NULL,
    "dimensions" TEXT,
    "quantityInStock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unit" "MaterialUnit" NOT NULL,
    "reorderLevel" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "location" TEXT,
    "supplier" TEXT,
    "costPerUnit" DOUBLE PRECISION,

    CONSTRAINT "Material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceRecord" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "shiftDate" TEXT NOT NULL,
    "clockIn" TIMESTAMP(3) NOT NULL,
    "clockOut" TIMESTAMP(3),
    "method" "AttendanceMethod" NOT NULL,
    "notes" TEXT,

    CONSTRAINT "AttendanceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GalleryImage" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "filePath" TEXT,
    "externalUrl" TEXT,
    "resolution" TEXT,
    "machineId" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GalleryImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertMessage" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "priority" "AlertPriority" NOT NULL DEFAULT 'info',
    "machineId" TEXT,
    "refId" TEXT,
    "lastMaintenance" TIMESTAMP(3),
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "acknowledged" BOOLEAN NOT NULL DEFAULT false,
    "dismissed" BOOLEAN NOT NULL DEFAULT false,
    "assignedTechnicianId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AlertMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonnelNote" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "category" "NoteCategory" NOT NULL DEFAULT 'general',
    "note" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonnelNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessPermission" (
    "id" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "admin" BOOLEAN NOT NULL DEFAULT true,
    "lead" BOOLEAN NOT NULL DEFAULT false,
    "operator" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "AccessPermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ShiftHandoffNote" (
    "id" TEXT NOT NULL,
    "machineId" TEXT,
    "shiftId" TEXT NOT NULL,
    "shiftDate" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "employeeId" TEXT,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShiftHandoffNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_employeeId_key" ON "User"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshToken_familyId_idx" ON "RefreshToken"("familyId");

-- CreateIndex
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken"("userId");

-- CreateIndex
CREATE INDEX "EmailOtp_email_purpose_idx" ON "EmailOtp"("email", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "Shift_name_key" ON "Shift"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_employeeCode_key" ON "Employee"("employeeCode");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_qrToken_key" ON "Employee"("qrToken");

-- CreateIndex
CREATE UNIQUE INDEX "ShiftAssignment_shiftId_employeeId_key" ON "ShiftAssignment"("shiftId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Machine_machineCode_key" ON "Machine"("machineCode");

-- CreateIndex
CREATE UNIQUE INDEX "Machine_currentJobId_key" ON "Machine"("currentJobId");

-- CreateIndex
CREATE UNIQUE INDEX "Part_partNumber_key" ON "Part"("partNumber");

-- CreateIndex
CREATE UNIQUE INDEX "GCodeFile_folder_fileName_key" ON "GCodeFile"("folder", "fileName");

-- CreateIndex
CREATE UNIQUE INDEX "Job_jobNumber_key" ON "Job"("jobNumber");

-- CreateIndex
CREATE UNIQUE INDEX "JobTooling_jobId_toolId_key" ON "JobTooling"("jobId", "toolId");

-- CreateIndex
CREATE UNIQUE INDEX "Operation_jobId_sequence_key" ON "Operation"("jobId", "sequence");

-- CreateIndex
CREATE INDEX "ProductionLog_machineId_shiftDate_idx" ON "ProductionLog"("machineId", "shiftDate");

-- CreateIndex
CREATE INDEX "ProductionLog_jobId_shiftDate_idx" ON "ProductionLog"("jobId", "shiftDate");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionLog_machineId_jobId_shiftId_shiftDate_hourBucket__key" ON "ProductionLog"("machineId", "jobId", "shiftId", "shiftDate", "hourBucket", "logType");

-- CreateIndex
CREATE UNIQUE INDEX "Tool_toolCode_key" ON "Tool"("toolCode");

-- CreateIndex
CREATE UNIQUE INDEX "Material_materialCode_key" ON "Material"("materialCode");

-- CreateIndex
CREATE INDEX "AttendanceRecord_shiftId_shiftDate_idx" ON "AttendanceRecord"("shiftId", "shiftDate");

-- CreateIndex
CREATE INDEX "AttendanceRecord_employeeId_shiftDate_idx" ON "AttendanceRecord"("employeeId", "shiftDate");

-- CreateIndex
CREATE UNIQUE INDEX "AlertMessage_refId_key" ON "AlertMessage"("refId");

-- CreateIndex
CREATE UNIQUE INDEX "AccessPermission_featureKey_key" ON "AccessPermission"("featureKey");

-- CreateIndex
CREATE INDEX "ShiftHandoffNote_shiftDate_shiftId_idx" ON "ShiftHandoffNote"("shiftDate", "shiftId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_assignedMachineId_fkey" FOREIGN KEY ("assignedMachineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftAssignment" ADD CONSTRAINT "ShiftAssignment_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftAssignment" ADD CONSTRAINT "ShiftAssignment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftAssignment" ADD CONSTRAINT "ShiftAssignment_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Machine" ADD CONSTRAINT "Machine_currentJobId_fkey" FOREIGN KEY ("currentJobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Machine" ADD CONSTRAINT "Machine_currentOperatorId_fkey" FOREIGN KEY ("currentOperatorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_partId_fkey" FOREIGN KEY ("partId") REFERENCES "Part"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_gcodeFileId_fkey" FOREIGN KEY ("gcodeFileId") REFERENCES "GCodeFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobTooling" ADD CONSTRAINT "JobTooling_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobTooling" ADD CONSTRAINT "JobTooling_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "Tool"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Operation" ADD CONSTRAINT "Operation_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Operation" ADD CONSTRAINT "Operation_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Operation" ADD CONSTRAINT "Operation_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionLog" ADD CONSTRAINT "ProductionLog_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionLog" ADD CONSTRAINT "ProductionLog_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionLog" ADD CONSTRAINT "ProductionLog_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionLog" ADD CONSTRAINT "ProductionLog_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionLog" ADD CONSTRAINT "ProductionLog_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "Operation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GalleryImage" ADD CONSTRAINT "GalleryImage_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlertMessage" ADD CONSTRAINT "AlertMessage_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlertMessage" ADD CONSTRAINT "AlertMessage_assignedTechnicianId_fkey" FOREIGN KEY ("assignedTechnicianId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonnelNote" ADD CONSTRAINT "PersonnelNote_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonnelNote" ADD CONSTRAINT "PersonnelNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandoffNote" ADD CONSTRAINT "ShiftHandoffNote_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandoffNote" ADD CONSTRAINT "ShiftHandoffNote_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandoffNote" ADD CONSTRAINT "ShiftHandoffNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandoffNote" ADD CONSTRAINT "ShiftHandoffNote_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
