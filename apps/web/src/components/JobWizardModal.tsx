import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  FileCode2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  calculateWizardEfficiency,
  type JobStatus,
  type MeasurementUnit,
  type PartDto,
  type Priority,
  type ShiftDto,
  type ToolDto,
} from '@cnc/shared';
import { apiClient, ApiError } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import type {
  GCodeListResponse,
  JobWithRelations,
  MachineWithRelations,
  RosterEmployee,
} from '../lib/types';
import { useToast } from './ToastProvider';

const BASE_MATERIALS = [
  'Aluminum 6061-T6',
  'Stainless Steel 316',
  'Titanium Ti-6Al-4V',
  'Brass C360',
  'Carbon Steel 1045',
  'Delrin',
] as const;

const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'urgent'];
const JOB_STATUSES: JobStatus[] = [
  'pending',
  'in_progress',
  'on_hold',
  'completed',
  'cancelled',
];

const SYNTAX_REGEX = /[GMN]\s?\d+/i;

interface JobWizardModalProps {
  open: boolean;
  editingJob: JobWithRelations | null;
  onClose: () => void;
  onSaved: (job: JobWithRelations) => void;
}

function generateJobCode(): string {
  const num = 1000 + Math.floor(Math.random() * 9000);
  return `J-${num}`;
}

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function JobWizardModal({
  open,
  editingJob,
  onClose,
  onSaved,
}: JobWizardModalProps) {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isEdit = editingJob !== null;

  // Section 1: Job Identification
  const [jobNumber, setJobNumber] = useState('');
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [partSearch, setPartSearch] = useState('');
  const [partDropdownOpen, setPartDropdownOpen] = useState(false);
  const [customer, setCustomer] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [status, setStatus] = useState<JobStatus>('pending');

  // Section 2: Technical Specs
  const [materialChoice, setMaterialChoice] = useState<string>(BASE_MATERIALS[0]);
  const [customMaterial, setCustomMaterial] = useState('');
  const [quantity, setQuantity] = useState('100');
  const [dailyTarget, setDailyTarget] = useState('120');
  const [tolerance, setTolerance] = useState('');

  // Section 3: Assignment Routing
  const [measurementUnit, setMeasurementUnit] = useState<MeasurementUnit>('MM');
  const [machineId, setMachineId] = useState('');
  const [operatorId, setOperatorId] = useState('');

  // Section 4: Tooling
  const [selectedToolIds, setSelectedToolIds] = useState<string[]>([]);
  const [toolPickerId, setToolPickerId] = useState('');

  // Section 5: Timeline
  const [setupHours, setSetupHours] = useState('1.0');
  const [cycleMinutes, setCycleMinutes] = useState('5.0');
  const [shiftId, setShiftId] = useState('');

  // Section 6: G-Code Attachment
  const [gcodeFileId, setGcodeFileId] = useState('');
  const [uploadedGCode, setUploadedGCode] = useState<{
    fileName: string;
    content: string;
    sizeBytes: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [submitError, setSubmitError] = useState<string | null>(null);

  const partsQuery = useQuery({
    queryKey: ['parts'],
    queryFn: () => apiClient.get<PartDto[]>('/api/parts'),
    enabled: open,
  });

  const machinesQuery = useQuery({
    queryKey: ['machines'],
    queryFn: () => apiClient.get<MachineWithRelations[]>('/api/machines'),
    enabled: open,
  });

  const rosterQuery = useQuery({
    queryKey: ['attendance', 'roster'],
    queryFn: () => apiClient.get<RosterEmployee[]>('/api/attendance/roster'),
    enabled: open && can('operator_pin_access'),
  });

  const shiftsQuery = useQuery({
    queryKey: ['attendance', 'shifts'],
    queryFn: () => apiClient.get<ShiftDto[]>('/api/attendance/shifts'),
    enabled: open,
  });

  const toolsQuery = useQuery({
    queryKey: ['inventory', 'tools'],
    queryFn: () => apiClient.get<ToolDto[]>('/api/inventory/tools'),
    enabled: open && can('inventory'),
  });

  const gcodesQuery = useQuery({
    queryKey: ['gcodes'],
    queryFn: () => apiClient.get<GCodeListResponse>('/api/gcodes'),
    enabled: open && can('g_code'),
  });

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setPartDropdownOpen(false);
    setUploadedGCode(null);
    setToolPickerId('');

    if (editingJob) {
      setJobNumber(editingJob.jobNumber);
      setSelectedPartId(editingJob.partId);
      setPartSearch(editingJob.part.name);
      setCustomer(editingJob.customer ?? '');
      setPriority(editingJob.priority);
      setDueDate(toDateInputValue(editingJob.dueDate));
      setStatus(editingJob.status);

      const mat = editingJob.part.material ?? BASE_MATERIALS[0];
      if ((BASE_MATERIALS as readonly string[]).includes(mat)) {
        setMaterialChoice(mat);
        setCustomMaterial('');
      } else {
        setMaterialChoice('CUSTOM');
        setCustomMaterial(mat);
      }

      setQuantity(String(editingJob.quantity));
      setDailyTarget(String(editingJob.dailyTarget));
      setTolerance(editingJob.part.tolerance ?? '');
      setMeasurementUnit(editingJob.measurementUnit);
      setMachineId(editingJob.machineId ?? '');
      setOperatorId(editingJob.operatorId ?? '');
      setSelectedToolIds(editingJob.tooling.map((t) => t.toolId));
      setSetupHours(
        editingJob.part.setupTimeMinutes !== null
          ? String(Math.round((editingJob.part.setupTimeMinutes / 60) * 100) / 100)
          : '1.0',
      );
      setCycleMinutes(
        editingJob.part.cycleTimeMinutes !== null
          ? String(editingJob.part.cycleTimeMinutes)
          : '5.0',
      );
      setShiftId(editingJob.shiftId ?? '');
      setGcodeFileId(editingJob.gcodeFileId ?? '');
    } else {
      setJobNumber(generateJobCode());
      setSelectedPartId(null);
      setPartSearch('');
      setCustomer('');
      setPriority('medium');
      setDueDate('');
      setStatus('pending');
      setMaterialChoice(BASE_MATERIALS[0]);
      setCustomMaterial('');
      setQuantity('100');
      setDailyTarget('120');
      setTolerance('');
      setMeasurementUnit('MM');
      setMachineId('');
      setOperatorId('');
      setSelectedToolIds([]);
      setSetupHours('1.0');
      setCycleMinutes('5.0');
      setShiftId('');
      setGcodeFileId('');
    }
  }, [open, editingJob]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const activeShifts = useMemo(
    () => (shiftsQuery.data ?? []).filter((s) => s.status === 'active'),
    [shiftsQuery.data],
  );

  const filteredParts = useMemo(() => {
    const q = partSearch.trim().toLowerCase();
    const list = partsQuery.data ?? [];
    if (!q) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.partNumber.toLowerCase().includes(q),
    );
  }, [partsQuery.data, partSearch]);

  const efficiency = useMemo(() => {
    return calculateWizardEfficiency({
      setupHours: Number(setupHours) || 0,
      quantity: Number(quantity) || 0,
      cycleTimeMinutes: Number(cycleMinutes) || 0,
    });
  }, [setupHours, quantity, cycleMinutes]);

  const setupPct =
    efficiency.totalHours > 0
      ? Math.round((efficiency.setupHours / efficiency.totalHours) * 100)
      : 0;
  const prodPct = Math.max(0, 100 - setupPct);

  const selectedMaterial =
    materialChoice === 'CUSTOM' ? customMaterial.trim() : materialChoice;

  const toolMap = useMemo(() => {
    const map = new Map<
      string,
      { id: string; toolCode: string; name: string; detail: string; available: boolean }
    >();
    for (const t of toolsQuery.data ?? []) {
      const parts = [t.diameter, t.material, t.coating].filter(Boolean);
      map.set(t.id, {
        id: t.id,
        toolCode: t.toolCode,
        name: t.name,
        detail: parts.join(' • '),
        available: t.quantity > 0 && (t.status === 'available' || t.status === 'in_use'),
      });
    }
    for (const existingTool of editingJob?.tooling ?? []) {
      if (!map.has(existingTool.toolId)) {
        map.set(existingTool.toolId, {
          id: existingTool.toolId,
          toolCode: existingTool.toolCode,
          name: existingTool.name,
          detail: existingTool.detail ?? '',
          available: existingTool.available,
        });
      }
    }
    return map;
  }, [toolsQuery.data, editingJob]);

  const syntaxVerified = useMemo(() => {
    if (uploadedGCode) {
      return SYNTAX_REGEX.test(uploadedGCode.content);
    }
    if (gcodeFileId) {
      const lib = gcodesQuery.data?.files.find((f) => f.id === gcodeFileId);
      if (lib) return SYNTAX_REGEX.test(lib.content);
    }
    return false;
  }, [uploadedGCode, gcodeFileId, gcodesQuery.data]);

  const selectedLibGCode = gcodesQuery.data?.files.find(
    (f) => f.id === gcodeFileId,
  );

  const isFormValid =
    jobNumber.trim().length > 0 &&
    partSearch.trim().length > 0 &&
    Number(quantity) > 0;

  const handleSelectPart = (part: PartDto) => {
    setSelectedPartId(part.id);
    setPartSearch(part.name);
    setPartDropdownOpen(false);
    if (part.material) {
      if ((BASE_MATERIALS as readonly string[]).includes(part.material)) {
        setMaterialChoice(part.material);
        setCustomMaterial('');
      } else {
        setMaterialChoice('CUSTOM');
        setCustomMaterial(part.material);
      }
    }
    if (part.tolerance) setTolerance(part.tolerance);
    if (part.setupTimeMinutes !== null) {
      setSetupHours(String(Math.round((part.setupTimeMinutes / 60) * 100) / 100));
    }
    if (part.cycleTimeMinutes !== null) {
      setCycleMinutes(String(part.cycleTimeMinutes));
    }
  };

  const handleGCodeFile = async (file: File) => {
    const allowed = ['.nc', '.gcode', '.ncf', '.tap', '.txt'];
    if (!allowed.some((ext) => file.name.toLowerCase().endsWith(ext))) {
      notify('Unsupported extension. Use .nc, .gcode, .ncf, .tap, or .txt', 'error');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      notify('G-Code file exceeds 2 MB limit.', 'error');
      return;
    }
    const content = await file.text();
    setUploadedGCode({
      fileName: file.name,
      content,
      sizeBytes: file.size,
    });
    setGcodeFileId('');
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) {
      void handleGCodeFile(file);
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const parsedQty = Math.max(1, Math.round(Number(quantity) || 1));
      const parsedDailyTarget = Math.max(1, Math.round(Number(dailyTarget) || 120));
      const setupTimeMinutes = Math.max(0, (Number(setupHours) || 0) * 60);
      const cycleTimeMinutes = Math.max(0, Number(cycleMinutes) || 0);
      const dueDateIso = dueDate ? `${dueDate}T18:00:00.000Z` : null;

      if (isEdit && editingJob) {
        let nextGCodeId: string | null = gcodeFileId || null;
        if (uploadedGCode && can('g_code')) {
          const createdGCode = await apiClient.post<{ id: string }>('/api/gcodes', {
            fileName: uploadedGCode.fileName,
            folder: '01_Production_Mill',
            content: uploadedGCode.content,
            isActive: true,
          });
          nextGCodeId = createdGCode.id;
        }

        if (
          selectedPartId &&
          (can('new_job_creation') || can('job_scheduler'))
        ) {
          await apiClient.patch(`/api/parts/${selectedPartId}`, {
            material: selectedMaterial || null,
            tolerance: tolerance.trim() || null,
            setupTimeMinutes,
            cycleTimeMinutes,
          });
        }

        return apiClient.patch<JobWithRelations>(`/api/jobs/${editingJob.id}`, {
          jobNumber: jobNumber.trim(),
          partId: selectedPartId ?? editingJob.partId,
          quantity: parsedQty,
          dailyTarget: parsedDailyTarget,
          customer: customer.trim() || null,
          priority,
          status,
          dueDate: dueDateIso,
          measurementUnit,
          machineId: machineId || null,
          operatorId: operatorId || null,
          shiftId: shiftId || null,
          toolIds: selectedToolIds,
          gcodeFileId: nextGCodeId,
        });
      }

      // Create mode (single transactional POST /api/jobs)
      const partPayload = selectedPartId
        ? {
            partId: selectedPartId,
            partOverrides: {
              material: selectedMaterial || null,
              tolerance: tolerance.trim() || null,
              setupTimeMinutes,
              cycleTimeMinutes,
            },
          }
        : {
            newPart: {
              partNumber: `PRT-${Date.now().toString().slice(-5)}`,
              name: partSearch.trim(),
              material: selectedMaterial || null,
              tolerance: tolerance.trim() || null,
              setupTimeMinutes,
              cycleTimeMinutes,
              galleryPaths: [],
            },
          };

      return apiClient.post<JobWithRelations>('/api/jobs', {
        jobNumber: jobNumber.trim(),
        ...partPayload,
        quantity: parsedQty,
        dailyTarget: parsedDailyTarget,
        customer: customer.trim() || null,
        priority,
        dueDate: dueDateIso,
        measurementUnit,
        machineId: machineId || null,
        operatorId: operatorId || null,
        shiftId: shiftId || null,
        toolIds: selectedToolIds,
        gcodeFileId: uploadedGCode ? null : gcodeFileId || null,
        ...(uploadedGCode
          ? {
              newGCode: {
                fileName: uploadedGCode.fileName,
                content: uploadedGCode.content,
              },
            }
          : {}),
      });
    },
    onSuccess: (savedJob) => {
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['parts'] });
      void queryClient.invalidateQueries({ queryKey: ['machines'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['gcodes'] });
      notify(isEdit ? `Job ${savedJob.jobNumber} updated.` : `Job ${savedJob.jobNumber} created.`, 'success');
      onSaved(savedJob);
    },
    onError: (err) => {
      setSubmitError(
        err instanceof ApiError ? err.message : 'Failed to save job.',
      );
    },
  });

  if (!open) return null;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!isFormValid) return;
    setSubmitError(null);
    saveMutation.mutate();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#151515]"
      role="dialog"
      aria-modal="true"
      aria-label={isEdit ? 'Edit Job Wizard' : 'New Job Wizard'}
    >
      {/* Sticky Top Header */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-[#333333] bg-[#1C1C1C] px-4 md:px-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[40px] items-center gap-2 border border-[#333333] bg-[#292929] px-3 text-xs uppercase tracking-[0.14em] text-[#A1A1A1] hover:border-[#FF6600] hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Back</span>
          </button>
          <div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-[#FF6600]">
              {isEdit ? 'CURRENT JOB EDITING' : 'INITIALIZE NEW JOB SEQUENCE'}
            </div>
            <h1 className="text-sm font-bold tracking-wider text-white sm:text-base">
              {isEdit ? `Editing ${editingJob.jobNumber}` : '6-Section Job Wizard'}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#22D3EE] sm:block">
            Est. Efficiency: {efficiency.estEfficiency.toFixed(1)}%
          </div>
          {isEdit ? (
            <select
              aria-label="Job Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as JobStatus)}
              className="min-h-[38px] border border-[#FF6600]/40 bg-[#292929] px-3 text-xs font-semibold uppercase text-[#FF6600] focus:border-[#FF6600] focus:outline-none"
            >
              {JOB_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st.replace('_', ' ').toUpperCase()}
                </option>
              ))}
            </select>
          ) : (
            <div className="border border-[#333333] bg-[#292929] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#A1A1A1]">
              STATUS: PENDING
            </div>
          )}
        </div>
      </header>

      {/* Scrollable Single-Page Form */}
      <form
        id="job-wizard-form"
        onSubmit={handleSubmit}
        className="flex-1 overflow-y-auto px-4 py-6 pb-28 md:px-6"
      >
        <div className="mx-auto max-w-4xl space-y-6">
          {submitError && (
            <div className="border border-[#F87171]/40 bg-[#F87171]/10 px-4 py-3 text-xs text-[#F87171]">
              {submitError}
            </div>
          )}

          {/* Section 1: Job Identification */}
          <section className="border border-[#333333] bg-[#1C1C1C] p-5">
            <h2 className="mb-4 text-xs font-bold uppercase tracking-[0.18em] text-[#FF6600]">
              01 // Job Identification
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Job ID *
                </label>
                <input
                  type="text"
                  value={jobNumber}
                  onChange={(e) => setJobNumber(e.target.value)}
                  required
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm font-bold text-[#FF6600] focus:border-[#FF6600] focus:outline-none"
                />
              </div>

              <div className="relative">
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Part Name / Designation *
                </label>
                <input
                  type="text"
                  value={partSearch}
                  onFocus={() => setPartDropdownOpen(true)}
                  onChange={(e) => {
                    setPartSearch(e.target.value);
                    setSelectedPartId(null);
                    setPartDropdownOpen(true);
                  }}
                  placeholder="Search existing part or type new..."
                  required
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
                />
                {selectedPartId ? (
                  <div className="mt-1 text-[10px] text-[#34D399]">
                    Linked to existing catalog part
                  </div>
                ) : partSearch.trim().length > 0 ? (
                  <div className="mt-1 text-[10px] text-[#FF6600]">
                    Will create new part inline on save
                  </div>
                ) : null}

                {partDropdownOpen && filteredParts.length > 0 && (
                  <div className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto border border-[#333333] bg-[#1C1C1C] shadow-xl">
                    {filteredParts.map((part) => (
                      <button
                        key={part.id}
                        type="button"
                        onClick={() => handleSelectPart(part)}
                        className="flex w-full items-center justify-between border-b border-[#333333]/60 px-3 py-2 text-left text-xs hover:bg-[#292929]"
                      >
                        <span className="text-white">{part.name}</span>
                        <span className="text-[#FF6600]">{part.partNumber}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setPartDropdownOpen(false)}
                      className="w-full px-3 py-1.5 text-left text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1] hover:bg-[#292929]"
                    >
                      Close list
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Customer
                </label>
                <input
                  type="text"
                  value={customer}
                  onChange={(e) => setCustomer(e.target.value)}
                  placeholder="AeroThrust Dynamics"
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                    Priority
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as Priority)}
                    className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs uppercase text-white focus:border-[#FF6600] focus:outline-none"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Section 2: Technical Specs */}
          <section className="border border-[#333333] bg-[#1C1C1C] p-5">
            <h2 className="mb-4 text-xs font-bold uppercase tracking-[0.18em] text-[#FF6600]">
              02 // Technical Specs
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Base Material
                </label>
                <select
                  value={materialChoice}
                  onChange={(e) => setMaterialChoice(e.target.value)}
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
                >
                  {BASE_MATERIALS.map((mat) => (
                    <option key={mat} value={mat}>
                      {mat}
                    </option>
                  ))}
                  <option value="CUSTOM">Custom Material...</option>
                </select>
                {materialChoice === 'CUSTOM' && (
                  <input
                    type="text"
                    value={customMaterial}
                    onChange={(e) => setCustomMaterial(e.target.value)}
                    placeholder="Enter custom alloy/grade"
                    className="mt-2 min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                  />
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Tolerance Requirement
                </label>
                <input
                  type="text"
                  value={tolerance}
                  onChange={(e) => setTolerance(e.target.value)}
                  placeholder="±0.01 mm"
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Target Quantity *
                </label>
                <input
                  type="number"
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white tabular-nums focus:border-[#FF6600] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Daily Target
                </label>
                <input
                  type="number"
                  min={1}
                  value={dailyTarget}
                  onChange={(e) => setDailyTarget(e.target.value)}
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white tabular-nums focus:border-[#FF6600] focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* Section 3: Assignment Routing */}
          <section className="border border-[#333333] bg-[#1C1C1C] p-5">
            <h2 className="mb-4 text-xs font-bold uppercase tracking-[0.18em] text-[#FF6600]">
              03 // Assignment Routing
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Measurement Unit
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['MM', 'IN'] as const).map((unit) => (
                    <button
                      key={unit}
                      type="button"
                      onClick={() => setMeasurementUnit(unit)}
                      className={`min-h-[44px] border text-xs font-bold tracking-[0.16em] ${
                        measurementUnit === unit
                          ? 'border-[#FF6600] bg-[#FF6600]/15 text-[#FF6600]'
                          : 'border-[#333333] bg-[#292929] text-[#A1A1A1] hover:text-white'
                      }`}
                    >
                      {unit}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Assigned Machine
                </label>
                <select
                  value={machineId}
                  onChange={(e) => setMachineId(e.target.value)}
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {(machinesQuery.data ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.machineCode} — {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Lead Operator
                </label>
                <select
                  value={operatorId}
                  onChange={(e) => setOperatorId(e.target.value)}
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {(rosterQuery.data ?? []).map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employeeCode} — {emp.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Section 4: Required Tooling Loadout */}
          <section className="border border-[#333333] bg-[#1C1C1C] p-5">
            <h2 className="mb-4 text-xs font-bold uppercase tracking-[0.18em] text-[#FF6600]">
              04 // Required Tooling Loadout
            </h2>
            {can('inventory') && (
              <div className="mb-4 flex flex-col gap-2 sm:flex-row">
                <select
                  value={toolPickerId}
                  onChange={(e) => setToolPickerId(e.target.value)}
                  className="min-h-[44px] flex-1 border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                >
                  <option value="">Select tool from crib...</option>
                  {(toolsQuery.data ?? [])
                    .filter((t) => !selectedToolIds.includes(t.id))
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.toolCode} — {t.name} ({t.status})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!toolPickerId}
                  onClick={() => {
                    if (toolPickerId && !selectedToolIds.includes(toolPickerId)) {
                      setSelectedToolIds((prev) => [...prev, toolPickerId]);
                      setToolPickerId('');
                    }
                  }}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 border border-[#FF6600]/40 bg-[#FF6600]/10 px-4 text-xs font-semibold uppercase tracking-[0.14em] text-[#FF6600] hover:bg-[#FF6600]/20 disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                  Add Tool
                </button>
              </div>
            )}

            {selectedToolIds.length === 0 ? (
              <div className="border border-dashed border-[#333333] bg-[#151515] p-4 text-xs text-[#A1A1A1]">
                No tooling attached yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {selectedToolIds.map((toolId) => {
                  const info = toolMap.get(toolId);
                  if (!info) return null;
                  return (
                    <div
                      key={toolId}
                      className="flex items-center justify-between border border-[#333333] bg-[#292929] px-3 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${
                            info.available ? 'bg-[#34D399]' : 'bg-[#F87171]'
                          }`}
                        />
                        <div>
                          <div className="text-xs font-bold text-white">
                            {info.toolCode} — {info.name}
                          </div>
                          {info.detail && (
                            <div className="text-[10px] text-[#A1A1A1]">
                              {info.detail}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${info.toolCode}`}
                        onClick={() =>
                          setSelectedToolIds((prev) =>
                            prev.filter((id) => id !== toolId),
                          )
                        }
                        className="p-1.5 text-[#A1A1A1] hover:text-[#F87171]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 5: Production Timeline */}
          <section className="border border-[#333333] bg-[#1C1C1C] p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-[#FF6600]">
                05 // Production Timeline
              </h2>
              <span className="border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#22D3EE]">
                Est. Efficiency: {efficiency.estEfficiency.toFixed(1)}%
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Est. Setup Time (Hrs)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.1"
                  value={setupHours}
                  onChange={(e) => setSetupHours(e.target.value)}
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm tabular-nums text-white focus:border-[#FF6600] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Cycle Time (Min / Part)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.1"
                  value={cycleMinutes}
                  onChange={(e) => setCycleMinutes(e.target.value)}
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm tabular-nums text-white focus:border-[#FF6600] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Total Est. Duration
                </label>
                <div className="flex min-h-[44px] items-center border border-[#333333] bg-[#151515] px-3 text-sm font-bold tabular-nums text-[#22D3EE]">
                  {efficiency.totalHours.toFixed(2)} hrs ({Math.round(efficiency.totalMinutes)} min)
                </div>
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-1.5 text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                Shift Assignment
              </div>
              <div className="flex flex-wrap gap-2">
                {activeShifts.map((shift) => {
                  const selected = shiftId === shift.id;
                  return (
                    <button
                      key={shift.id}
                      type="button"
                      onClick={() => setShiftId(selected ? '' : shift.id)}
                      className={`min-h-[40px] border px-3 text-xs uppercase tracking-[0.12em] ${
                        selected
                          ? 'border-[#FF6600] bg-[#FF6600]/15 font-semibold text-[#FF6600]'
                          : 'border-[#333333] bg-[#292929] text-[#A1A1A1] hover:text-white'
                      }`}
                    >
                      {shift.name} ({shift.startTime}–{shift.endTime})
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-1 flex justify-between text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                <span>Setup ({setupPct}%)</span>
                <span>Production ({prodPct}%)</span>
                <span>Completion</span>
              </div>
              <div className="flex h-3 w-full overflow-hidden border border-[#333333] bg-[#151515]">
                <div
                  className="bg-[#FF6600]"
                  style={{ width: `${setupPct}%` }}
                />
                <div
                  className="bg-[#34D399]"
                  style={{ width: `${prodPct}%` }}
                />
              </div>
            </div>
          </section>

          {/* Section 6: G-Code Program Attachment */}
          {can('g_code_program_attachment') && (
            <section className="border border-[#333333] bg-[#1C1C1C] p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-[#FF6600]">
                  06 // G-Code Program Attachment
                </h2>
                {syntaxVerified && (
                  <span className="flex items-center gap-1 border border-[#34D399]/40 bg-[#34D399]/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#34D399]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    SYNTAX VERIFIED
                  </span>
                )}
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`cursor-pointer border border-dashed p-5 text-center transition-colors ${
                  isDragging
                    ? 'border-[#FF6600] bg-[#FF6600]/10'
                    : 'border-[#333333] bg-[#151515] hover:border-[#FF6600]/60'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".nc,.gcode,.ncf,.tap,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleGCodeFile(file);
                  }}
                />
                <Upload className="mx-auto h-5 w-5 text-[#FF6600]" />
                <div className="mt-2 text-xs text-white">
                  Drop G-Code program here or click to browse
                </div>
                <div className="mt-0.5 text-[10px] text-[#A1A1A1]">
                  .nc, .gcode, .ncf, .tap, .txt (max 2 MB)
                </div>
              </div>

              {uploadedGCode && (
                <div className="mt-3 flex items-center justify-between border border-[#34D399]/40 bg-[#292929] px-3 py-2 text-xs">
                  <div className="flex items-center gap-2 text-white">
                    <FileCode2 className="h-4 w-4 text-[#22D3EE]" />
                    <span>{uploadedGCode.fileName}</span>
                    <span className="text-[#A1A1A1]">
                      ({(uploadedGCode.sizeBytes / 1024).toFixed(2)} KB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUploadedGCode(null)}
                    className="text-[10px] uppercase tracking-[0.14em] text-[#F87171] hover:underline"
                  >
                    Remove
                  </button>
                </div>
              )}

              {can('g_code') && (
                <div className="mt-4">
                  <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                    Or Attach From G-Code Library
                  </label>
                  <select
                    value={gcodeFileId}
                    onChange={(e) => {
                      setGcodeFileId(e.target.value);
                      if (e.target.value) setUploadedGCode(null);
                    }}
                    className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                  >
                    <option value="">None attached</option>
                    {(gcodesQuery.data?.files ?? []).map((file) => (
                      <option key={file.id} value={file.id}>
                        [{file.folder}] {file.fileName} ({file.sizeKb.toFixed(2)} KB)
                      </option>
                    ))}
                  </select>
                  {selectedLibGCode && (
                    <div className="mt-1 text-[10px] text-[#A1A1A1]">
                      Selected: {selectedLibGCode.fileName} •{' '}
                      {selectedLibGCode.linesCount} lines •{' '}
                      {selectedLibGCode.sizeKb.toFixed(2)} KB
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </form>

      {/* Fixed Bottom Action Bar */}
      <footer className="fixed inset-x-0 bottom-0 flex h-20 items-center justify-between border-t border-[#333333] bg-[#1C1C1C] px-4 md:px-6">
        <button
          type="button"
          onClick={onClose}
          disabled={saveMutation.isPending}
          className="min-h-[44px] border border-[#333333] bg-[#292929] px-5 text-xs uppercase tracking-[0.16em] text-[#A1A1A1] hover:text-white disabled:opacity-50"
        >
          {isEdit ? 'Discard' : 'Cancel Setup'}
        </button>

        <button
          type="submit"
          form="job-wizard-form"
          disabled={!isFormValid || saveMutation.isPending}
          className="min-h-[44px] bg-[#FF6600] px-6 text-xs font-bold uppercase tracking-[0.18em] text-white hover:bg-[#FF6600]/90 disabled:opacity-40"
        >
          {saveMutation.isPending
            ? 'SAVING...'
            : isEdit
              ? 'SAVE'
              : 'ADD JOB'}
        </button>
      </footer>
    </div>
  );
}
