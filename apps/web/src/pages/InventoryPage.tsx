import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Edit3,
  Minus,
  PackagePlus,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  FastenerCategory,
  FastenerDriveType,
  FastenerDto,
  MaterialDto,
  MaterialForm,
  MaterialUnit,
  ToolCategory,
  ToolDto,
  ToolMaterial,
  ToolStatus,
  ToolTypeDto,
  ToolTypeStatus,
} from '@cnc/shared';
import { apiClient, ApiError } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import type { InventoryAlertItem, InventoryAlertsResponse } from '../lib/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Modal } from '../components/Modal';
import { StatusPill } from '../components/StatusPill';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';

type InventoryTab = 'tooling' | 'fasteners' | 'misc' | 'materials';
type ToolingSubView = 'types' | 'crib';

const TOOL_CATEGORIES: ToolCategory[] = [
  'end_mill',
  'face_mill',
  'drill',
  'tap',
  'reamer',
  'insert',
  'boring_bar',
  'chamfer',
  'thread_mill',
  'probe',
  'fixture',
  'other',
];
const TOOL_MATERIALS: ToolMaterial[] = [
  'hss',
  'carbide',
  'cobalt',
  'ceramic',
  'diamond',
  'indexable',
];
const TOOL_STATUSES: ToolStatus[] = [
  'available',
  'in_use',
  'worn',
  'broken',
  'sharpening',
];
const TOOL_TYPE_STATUSES: ToolTypeStatus[] = ['active', 'standby', 'maintenance'];
const DRIVE_TYPES: FastenerDriveType[] = ['hex', 'socket', 'button', 'torx'];
const MATERIAL_FORMS: MaterialForm[] = [
  'bar',
  'sheet',
  'plate',
  'tube',
  'block',
  'rod',
  'wire',
  'other',
];
const MATERIAL_UNITS: MaterialUnit[] = ['kg', 'meter', 'piece', 'sheet', 'liter'];

function InsertShapeBadge({ code, shape }: { code: string; shape: string }) {
  const lower = shape.toLowerCase();
  const icon = (() => {
    if (lower.includes('triangle')) {
      return (
        <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0">
          <polygon points="8,2 14,13 2,13" fill="none" stroke="#22D3EE" strokeWidth="1.5" />
        </svg>
      );
    }
    if (lower.includes('diamond')) {
      return (
        <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0">
          <polygon points="8,1 13,8 8,15 3,8" fill="none" stroke="#FF6600" strokeWidth="1.5" />
        </svg>
      );
    }
    if (lower.includes('square')) {
      return (
        <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0">
          <rect x="3" y="3" width="10" height="10" fill="none" stroke="#34D399" strokeWidth="1.5" />
        </svg>
      );
    }
    if (lower.includes('pentagon')) {
      return (
        <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0">
          <polygon points="8,1.5 14.5,6.5 12,14 4,14 1.5,6.5" fill="none" stroke="#22D3EE" strokeWidth="1.5" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0">
        <circle cx="8" cy="8" r="5" fill="none" stroke="#A1A1A1" strokeWidth="1.5" />
      </svg>
    );
  })();

  return (
    <span className="inline-flex items-center gap-1 border border-[#333333] bg-[#151515] px-1.5 py-0.5 text-[9px] text-[#A1A1A1]">
      {icon}
      <span className="text-white">{code}</span>
    </span>
  );
}

function LowBadge() {
  return (
    <span className="inline-flex items-center border border-[#F87171]/50 bg-[#F87171]/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-[#F87171]">
      LOW
    </span>
  );
}

export function InventoryPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const canToolTypes = can('add_new_tool_type');
  const canTools = can('tooling_management');
  const canFasteners = can('fastener_management');
  const canMaterials = can('inventory_management');

  const [tab, setTab] = useState<InventoryTab>('tooling');
  const [toolingView, setToolingView] = useState<ToolingSubView>('types');
  const [search, setSearch] = useState('');

  // Quick restock popover state on alert items
  const [restockTargetKey, setRestockTargetKey] = useState<string | null>(null);
  const [restockQty, setRestockQty] = useState('10');

  // CRUD Modal state
  const [toolTypeModal, setToolTypeModal] = useState<{
    open: boolean;
    editing: ToolTypeDto | null;
  }>({ open: false, editing: null });
  const [toolModal, setToolModal] = useState<{
    open: boolean;
    editing: ToolDto | null;
  }>({ open: false, editing: null });
  const [fastenerModal, setFastenerModal] = useState<{
    open: boolean;
    category: FastenerCategory;
    editing: FastenerDto | null;
  }>({ open: false, category: 'fastener', editing: null });
  const [materialModal, setMaterialModal] = useState<{
    open: boolean;
    editing: MaterialDto | null;
  }>({ open: false, editing: null });

  const [deleteTarget, setDeleteTarget] = useState<{
    endpoint: string;
    label: string;
  } | null>(null);

  // Forms
  const [ttForm, setTtForm] = useState({
    name: '',
    isoCode: '',
    diameter: '',
    material: '',
    shank: '',
    qty: '0',
    lowStockLevel: '2',
    status: 'active' as ToolTypeStatus,
    insertsText: '',
  });
  const [tForm, setTForm] = useState({
    toolCode: '',
    name: '',
    type: 'end_mill' as ToolCategory,
    diameter: '',
    material: 'carbide' as ToolMaterial,
    quantity: '1',
    status: 'available' as ToolStatus,
    location: '',
    expectedLifeMinutes: '',
    usedMinutes: '0',
  });
  const [fForm, setFForm] = useState({
    typeIdentifier: '',
    alloy: '',
    threadPitch: '',
    screwLength: '',
    qty: '0',
    lowStockLevel: '5',
    driveType: '' as '' | FastenerDriveType,
    sparesText: '',
  });
  const [mForm, setMForm] = useState({
    materialCode: '',
    name: '',
    grade: '',
    form: 'bar' as MaterialForm,
    dimensions: '',
    quantityInStock: '0',
    unit: 'kg' as MaterialUnit,
    reorderLevel: '10',
    location: '',
    supplier: '',
  });

  const alertsQuery = useQuery({
    queryKey: ['inventory-alerts'],
    queryFn: () => apiClient.get<InventoryAlertsResponse>('/api/inventory/alerts'),
  });
  const toolTypesQuery = useQuery({
    queryKey: ['inventory', 'tool-types'],
    queryFn: () => apiClient.get<ToolTypeDto[]>('/api/inventory/tool-types'),
  });
  const toolsQuery = useQuery({
    queryKey: ['inventory', 'tools'],
    queryFn: () => apiClient.get<ToolDto[]>('/api/inventory/tools'),
  });
  const fastenersQuery = useQuery({
    queryKey: ['inventory', 'fasteners'],
    queryFn: () => apiClient.get<FastenerDto[]>('/api/inventory/fasteners'),
  });
  const materialsQuery = useQuery({
    queryKey: ['inventory', 'materials'],
    queryFn: () => apiClient.get<MaterialDto[]>('/api/inventory/materials'),
  });

  const invalidateInventory = () => {
    void queryClient.invalidateQueries({ queryKey: ['inventory-alerts'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    void queryClient.invalidateQueries({ queryKey: ['alerts'] });
  };

  const restockMutation = useMutation({
    mutationFn: ({ endpoint, addQty }: { endpoint: string; addQty: number }) =>
      apiClient.post(endpoint, { addQty }),
    onSuccess: () => {
      setRestockTargetKey(null);
      notify('Stock replenished.', 'success');
      invalidateInventory();
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Restock failed.', 'error');
    },
  });

  const adjustMutation = useMutation({
    mutationFn: ({ endpoint, body }: { endpoint: string; body: Record<string, number> }) =>
      apiClient.patch(endpoint, body),
    onSuccess: () => invalidateInventory(),
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Quantity update failed.', 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (endpoint: string) => apiClient.delete(endpoint),
    onSuccess: () => {
      setDeleteTarget(null);
      notify('Item removed.', 'info');
      invalidateInventory();
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Delete failed.', 'error');
    },
  });

  const saveToolTypeMutation = useMutation({
    mutationFn: async () => {
      const inserts = ttForm.insertsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [code, shape] = line.split(':').map((s) => s.trim());
          return { code: code || line, shape: shape || 'square' };
        });
      const payload = {
        name: ttForm.name.trim(),
        isoCode: ttForm.isoCode.trim() || null,
        diameter: ttForm.diameter.trim() || null,
        material: ttForm.material.trim() || null,
        shank: ttForm.shank.trim() || null,
        qty: Math.max(0, Math.round(Number(ttForm.qty) || 0)),
        lowStockLevel: Math.max(0, Math.round(Number(ttForm.lowStockLevel) || 0)),
        status: ttForm.status,
        inserts,
      };
      if (toolTypeModal.editing) {
        return apiClient.patch(`/api/inventory/tool-types/${toolTypeModal.editing.id}`, payload);
      }
      return apiClient.post('/api/inventory/tool-types', payload);
    },
    onSuccess: () => {
      notify('Tool type saved.', 'success');
      setToolTypeModal({ open: false, editing: null });
      invalidateInventory();
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Save failed.', 'error'),
  });

  const saveToolMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        toolCode: tForm.toolCode.trim(),
        name: tForm.name.trim(),
        type: tForm.type,
        diameter: tForm.diameter.trim() || null,
        material: tForm.material,
        quantity: Math.max(0, Math.round(Number(tForm.quantity) || 0)),
        status: tForm.status,
        location: tForm.location.trim() || null,
        expectedLifeMinutes: tForm.expectedLifeMinutes
          ? Math.max(1, Math.round(Number(tForm.expectedLifeMinutes)))
          : null,
        usedMinutes: Math.max(0, Math.round(Number(tForm.usedMinutes) || 0)),
      };
      if (toolModal.editing) {
        return apiClient.patch(`/api/inventory/tools/${toolModal.editing.id}`, payload);
      }
      return apiClient.post('/api/inventory/tools', payload);
    },
    onSuccess: () => {
      notify('Tool crib entry saved.', 'success');
      setToolModal({ open: false, editing: null });
      invalidateInventory();
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Save failed.', 'error'),
  });

  const saveFastenerMutation = useMutation({
    mutationFn: async () => {
      const spares = fForm.sparesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = {
        typeIdentifier: fForm.typeIdentifier.trim(),
        alloy: fForm.alloy.trim() || null,
        threadPitch: fForm.threadPitch.trim() || null,
        screwLength: fForm.screwLength.trim() || null,
        qty: Math.max(0, Math.round(Number(fForm.qty) || 0)),
        lowStockLevel: Math.max(0, Math.round(Number(fForm.lowStockLevel) || 0)),
        driveType: fForm.driveType || null,
        spares,
        category: fastenerModal.category,
      };
      if (fastenerModal.editing) {
        return apiClient.patch(`/api/inventory/fasteners/${fastenerModal.editing.id}`, payload);
      }
      return apiClient.post('/api/inventory/fasteners', payload);
    },
    onSuccess: () => {
      notify('Item saved.', 'success');
      setFastenerModal({ open: false, category: 'fastener', editing: null });
      invalidateInventory();
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Save failed.', 'error'),
  });

  const saveMaterialMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        materialCode: mForm.materialCode.trim(),
        name: mForm.name.trim(),
        grade: mForm.grade.trim() || null,
        form: mForm.form,
        dimensions: mForm.dimensions.trim() || null,
        quantityInStock: Math.max(0, Number(mForm.quantityInStock) || 0),
        unit: mForm.unit,
        reorderLevel: Math.max(0, Number(mForm.reorderLevel) || 0),
        location: mForm.location.trim() || null,
        supplier: mForm.supplier.trim() || null,
      };
      if (materialModal.editing) {
        return apiClient.patch(`/api/inventory/materials/${materialModal.editing.id}`, payload);
      }
      return apiClient.post('/api/inventory/materials', payload);
    },
    onSuccess: () => {
      notify('Material saved.', 'success');
      setMaterialModal({ open: false, editing: null });
      invalidateInventory();
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Save failed.', 'error'),
  });

  const q = search.trim().toLowerCase();

  const filteredToolTypes = useMemo(
    () =>
      (toolTypesQuery.data ?? []).filter(
        (t) =>
          !q ||
          t.name.toLowerCase().includes(q) ||
          (t.isoCode ?? '').toLowerCase().includes(q) ||
          (t.material ?? '').toLowerCase().includes(q),
      ),
    [toolTypesQuery.data, q],
  );

  const filteredTools = useMemo(
    () =>
      (toolsQuery.data ?? []).filter(
        (t) =>
          !q ||
          t.toolCode.toLowerCase().includes(q) ||
          t.name.toLowerCase().includes(q) ||
          t.material.toLowerCase().includes(q),
      ),
    [toolsQuery.data, q],
  );

  const filteredFasteners = useMemo(
    () =>
      (fastenersQuery.data ?? [])
        .filter((f) => f.category === 'fastener')
        .filter(
          (f) =>
            !q ||
            f.typeIdentifier.toLowerCase().includes(q) ||
            (f.alloy ?? '').toLowerCase().includes(q),
        ),
    [fastenersQuery.data, q],
  );

  const filteredMisc = useMemo(
    () =>
      (fastenersQuery.data ?? [])
        .filter((f) => f.category === 'misc')
        .filter(
          (f) =>
            !q ||
            f.typeIdentifier.toLowerCase().includes(q) ||
            f.spares.some((s) => s.toLowerCase().includes(q)),
        ),
    [fastenersQuery.data, q],
  );

  const filteredMaterials = useMemo(
    () =>
      (materialsQuery.data ?? []).filter(
        (m) =>
          !q ||
          m.materialCode.toLowerCase().includes(q) ||
          m.name.toLowerCase().includes(q) ||
          (m.grade ?? '').toLowerCase().includes(q),
      ),
    [materialsQuery.data, q],
  );

  const allAlerts: InventoryAlertItem[] = [
    ...(alertsQuery.data?.toolTypes ?? []),
    ...(alertsQuery.data?.fasteners ?? []),
    ...(alertsQuery.data?.materials ?? []),
  ];

  const getRestockMeta = (item: InventoryAlertItem) => {
    if (item.itemType === 'tool_type') {
      return {
        endpoint: `/api/inventory/tool-types/${item.id}/restock`,
        allowed: canToolTypes,
      };
    }
    if (item.itemType === 'material') {
      return {
        endpoint: `/api/inventory/materials/${item.id}/restock`,
        allowed: canMaterials,
      };
    }
    return {
      endpoint: `/api/inventory/fasteners/${item.id}/restock`,
      allowed: canFasteners,
    };
  };

  const openAddAction = () => {
    if (tab === 'tooling') {
      if (toolingView === 'types' && canToolTypes) {
        setTtForm({
          name: '',
          isoCode: '',
          diameter: '',
          material: '',
          shank: '',
          qty: '0',
          lowStockLevel: '2',
          status: 'active',
          insertsText: '',
        });
        setToolTypeModal({ open: true, editing: null });
      } else if (toolingView === 'crib' && canTools) {
        setTForm({
          toolCode: '',
          name: '',
          type: 'end_mill',
          diameter: '',
          material: 'carbide',
          quantity: '1',
          status: 'available',
          location: '',
          expectedLifeMinutes: '',
          usedMinutes: '0',
        });
        setToolModal({ open: true, editing: null });
      }
    } else if ((tab === 'fasteners' || tab === 'misc') && canFasteners) {
      setFForm({
        typeIdentifier: '',
        alloy: '',
        threadPitch: '',
        screwLength: '',
        qty: '0',
        lowStockLevel: '5',
        driveType: '',
        sparesText: '',
      });
      setFastenerModal({
        open: true,
        category: tab === 'misc' ? 'misc' : 'fastener',
        editing: null,
      });
    } else if (tab === 'materials' && canMaterials) {
      setMForm({
        materialCode: '',
        name: '',
        grade: '',
        form: 'bar',
        dimensions: '',
        quantityInStock: '0',
        unit: 'kg',
        reorderLevel: '10',
        location: '',
        supplier: '',
      });
      setMaterialModal({ open: true, editing: null });
    }
  };

  const canAddCurrent =
    (tab === 'tooling' &&
      ((toolingView === 'types' && canToolTypes) ||
        (toolingView === 'crib' && canTools))) ||
    ((tab === 'fasteners' || tab === 'misc') && canFasteners) ||
    (tab === 'materials' && canMaterials);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[10px] uppercase tracking-[0.2em] text-[#A1A1A1]">
            TOOLING & RESOURCES // STOCK CONTROL
          </div>
          <h1 className="text-2xl font-bold tracking-wide text-white md:text-[28px]">
            Inventory
          </h1>
        </div>
        {canAddCurrent && (
          <button
            type="button"
            onClick={openAddAction}
            className="flex min-h-[44px] items-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.16em] text-white hover:bg-[#FF6600]/90"
          >
            <Plus className="h-4 w-4" />
            Add Item
          </button>
        )}
      </div>

      {/* Unified Critical Alerts Panel */}
      {allAlerts.length > 0 && (
        <TerminalPanel className="border-[#F87171]/50 bg-[#F87171]/5 p-4">
          <div className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#F87171]">
            <AlertTriangle className="h-4 w-4" />
            Critical Low-Stock Alerts ({allAlerts.length})
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {allAlerts.map((item) => {
              const key = `${item.itemType}:${item.id}`;
              const meta = getRestockMeta(item);
              const isOpen = restockTargetKey === key;
              const suggested = Math.max(5, Math.ceil(item.threshold * 2 - item.qty));

              return (
                <div
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-2 border border-[#F87171]/30 bg-[#1C1C1C] px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <LowBadge />
                      <span className="truncate font-semibold text-white">
                        {item.name}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] uppercase tracking-[0.1em] text-[#A1A1A1]">
                      {item.itemType.replace('_', ' ')}
                      {item.code ? ` · ${item.code}` : ''} · {item.qty}
                      {item.unit ? ` ${item.unit}` : ''} / threshold {item.threshold}
                    </div>
                  </div>

                  {meta.allowed &&
                    (isOpen ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          value={restockQty}
                          onChange={(e) => setRestockQty(e.target.value)}
                          className="min-h-[34px] w-16 border border-[#333333] bg-[#292929] px-2 text-xs tabular-nums text-white focus:border-[#FF6600] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={restockMutation.isPending}
                          onClick={() =>
                            restockMutation.mutate({
                              endpoint: meta.endpoint,
                              addQty: Math.max(1, Number(restockQty) || suggested),
                            })
                          }
                          className="min-h-[34px] bg-[#34D399] px-2.5 text-[10px] font-bold uppercase text-[#151515]"
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => setRestockTargetKey(null)}
                          className="min-h-[34px] border border-[#333333] px-2 text-[10px] text-[#A1A1A1]"
                        >
                          ×
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setRestockQty(String(suggested));
                          setRestockTargetKey(key);
                        }}
                        className="flex min-h-[34px] items-center gap-1 border border-[#FF6600]/40 bg-[#FF6600]/10 px-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#FF6600] hover:bg-[#FF6600]/20"
                      >
                        <PackagePlus className="h-3.5 w-3.5" />
                        Restock
                      </button>
                    ))}
                </div>
              );
            })}
          </div>
        </TerminalPanel>
      )}

      {/* Tabs + Search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: 'tooling', label: 'Tooling' },
              { key: 'fasteners', label: 'Fasteners' },
              { key: 'misc', label: 'Miscellaneous' },
              { key: 'materials', label: 'Materials' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`min-h-[40px] border px-4 text-xs font-semibold uppercase tracking-[0.14em] ${
                tab === item.key
                  ? 'border-[#FF6600]/50 bg-[#FF6600]/10 text-[#FF6600]'
                  : 'border-[#333333] bg-[#1C1C1C] text-[#A1A1A1] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#A1A1A1]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search inventory..."
            className="min-h-[40px] w-full border border-[#333333] bg-[#292929] pr-3 pl-9 text-xs text-white focus:border-[#FF6600] focus:outline-none"
          />
        </div>
      </div>

      {/* Tooling Sub-Toggle */}
      {tab === 'tooling' && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setToolingView('types')}
            className={`min-h-[36px] border px-3 text-[10px] font-semibold uppercase tracking-[0.14em] ${
              toolingView === 'types'
                ? 'border-[#22D3EE]/50 bg-[#22D3EE]/10 text-[#22D3EE]'
                : 'border-[#333333] bg-[#1C1C1C] text-[#A1A1A1]'
            }`}
          >
            Tool Types ({toolTypesQuery.data?.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setToolingView('crib')}
            className={`min-h-[36px] border px-3 text-[10px] font-semibold uppercase tracking-[0.14em] ${
              toolingView === 'crib'
                ? 'border-[#22D3EE]/50 bg-[#22D3EE]/10 text-[#22D3EE]'
                : 'border-[#333333] bg-[#1C1C1C] text-[#A1A1A1]'
            }`}
          >
            Tool Crib ({toolsQuery.data?.length ?? 0})
          </button>
        </div>
      )}

      {/* Tab Tables */}
      <TerminalPanel className="overflow-hidden">
        <div className="overflow-x-auto">
          {tab === 'tooling' && toolingView === 'types' && (
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#333333] bg-[#151515] text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                  <th className="px-4 py-3">Tool Type</th>
                  <th className="px-4 py-3">Diameter</th>
                  <th className="px-4 py-3">Material</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">Status</th>
                  {canToolTypes && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#333333]">
                {filteredToolTypes.map((tt) => {
                  const isLow = tt.qty <= tt.lowStockLevel;
                  const inserts = Array.isArray(tt.inserts) ? tt.inserts : [];
                  return (
                    <tr key={tt.id} className="hover:bg-[#292929]/30">
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-white">{tt.name}</span>
                          {tt.isoCode && (
                            <span className="border border-[#333333] bg-[#292929] px-1.5 py-0.5 text-[9px] text-[#22D3EE]">
                              {tt.isoCode}
                            </span>
                          )}
                          {isLow && <LowBadge />}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {tt.shank && (
                            <span className="text-[10px] text-[#A1A1A1]">
                              Shank: {tt.shank}
                            </span>
                          )}
                          {inserts.map((ins, idx) => (
                            <InsertShapeBadge
                              key={`${tt.id}-${idx}`}
                              code={ins.code}
                              shape={ins.shape}
                            />
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-white">{tt.diameter ?? '—'}</td>
                      <td className="px-4 py-3 text-white">{tt.material ?? '—'}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          {canToolTypes && (
                            <button
                              type="button"
                              aria-label={`Decrement ${tt.name}`}
                              onClick={() =>
                                adjustMutation.mutate({
                                  endpoint: `/api/inventory/tool-types/${tt.id}`,
                                  body: { qty: Math.max(0, tt.qty - 1) },
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#292929] text-white hover:border-[#FF6600]"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                          )}
                          <span className="w-8 text-center font-bold tabular-nums text-white">
                            {tt.qty}
                          </span>
                          {canToolTypes && (
                            <button
                              type="button"
                              aria-label={`Increment ${tt.name}`}
                              onClick={() =>
                                adjustMutation.mutate({
                                  endpoint: `/api/inventory/tool-types/${tt.id}`,
                                  body: { qty: tt.qty + 1 },
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#292929] text-white hover:border-[#FF6600]"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill status={tt.status} />
                      </td>
                      {canToolTypes && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setTtForm({
                                  name: tt.name,
                                  isoCode: tt.isoCode ?? '',
                                  diameter: tt.diameter ?? '',
                                  material: tt.material ?? '',
                                  shank: tt.shank ?? '',
                                  qty: String(tt.qty),
                                  lowStockLevel: String(tt.lowStockLevel),
                                  status: tt.status,
                                  insertsText: inserts
                                    .map((i) => `${i.code}: ${i.shape}`)
                                    .join('\n'),
                                });
                                setToolTypeModal({ open: true, editing: tt });
                              }}
                              className="p-1.5 text-[#A1A1A1] hover:text-white"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  endpoint: `/api/inventory/tool-types/${tt.id}`,
                                  label: tt.name,
                                })
                              }
                              className="p-1.5 text-[#A1A1A1] hover:text-[#F87171]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {tab === 'tooling' && toolingView === 'crib' && (
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#333333] bg-[#151515] text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                  <th className="px-4 py-3">Tool</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Dia / Material</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Tool Life</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">Status</th>
                  {canTools && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#333333]">
                {filteredTools.map((t) => {
                  const lifePct =
                    t.expectedLifeMinutes && t.expectedLifeMinutes > 0
                      ? Math.min(
                          100,
                          Math.round((t.usedMinutes / t.expectedLifeMinutes) * 100),
                        )
                      : 0;
                  return (
                    <tr key={t.id} className="hover:bg-[#292929]/30">
                      <td className="px-4 py-3">
                        <div className="font-bold text-[#FF6600]">{t.toolCode}</div>
                        <div className="text-white">{t.name}</div>
                      </td>
                      <td className="px-4 py-3 uppercase text-[#A1A1A1]">
                        {t.type.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-3 text-white">
                        {t.diameter ?? '—'} · {t.material}
                      </td>
                      <td className="px-4 py-3 text-[#A1A1A1]">{t.location ?? '—'}</td>
                      <td className="px-4 py-3">
                        <div className="w-28">
                          <div className="mb-1 text-[10px] tabular-nums text-[#A1A1A1]">
                            {t.usedMinutes}/{t.expectedLifeMinutes ?? '—'}m
                          </div>
                          <div className="h-1.5 w-full bg-[#292929]">
                            <div
                              className={lifePct > 80 ? 'h-full bg-[#F87171]' : 'h-full bg-[#34D399]'}
                              style={{ width: `${lifePct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          {canTools && (
                            <button
                              type="button"
                              onClick={() =>
                                adjustMutation.mutate({
                                  endpoint: `/api/inventory/tools/${t.id}`,
                                  body: { quantity: Math.max(0, t.quantity - 1) },
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#292929] text-white"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                          )}
                          <span className="w-6 text-center font-bold tabular-nums text-white">
                            {t.quantity}
                          </span>
                          {canTools && (
                            <button
                              type="button"
                              onClick={() =>
                                adjustMutation.mutate({
                                  endpoint: `/api/inventory/tools/${t.id}`,
                                  body: { quantity: t.quantity + 1 },
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#292929] text-white"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill
                          status={t.status === 'available' ? 'running' : t.status === 'worn' || t.status === 'broken' ? 'fault' : 'setup'}
                          label={t.status}
                        />
                      </td>
                      {canTools && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setTForm({
                                  toolCode: t.toolCode,
                                  name: t.name,
                                  type: t.type,
                                  diameter: t.diameter ?? '',
                                  material: t.material,
                                  quantity: String(t.quantity),
                                  status: t.status,
                                  location: t.location ?? '',
                                  expectedLifeMinutes: t.expectedLifeMinutes ? String(t.expectedLifeMinutes) : '',
                                  usedMinutes: String(t.usedMinutes),
                                });
                                setToolModal({ open: true, editing: t });
                              }}
                              className="p-1.5 text-[#A1A1A1] hover:text-white"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  endpoint: `/api/inventory/tools/${t.id}`,
                                  label: `${t.toolCode} ${t.name}`,
                                })
                              }
                              className="p-1.5 text-[#A1A1A1] hover:text-[#F87171]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {tab === 'fasteners' && (
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#333333] bg-[#151515] text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                  <th className="px-4 py-3">Type Identifier</th>
                  <th className="px-4 py-3">Alloy</th>
                  <th className="px-4 py-3">Pitch</th>
                  <th className="px-4 py-3">Length</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">Status</th>
                  {canFasteners && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#333333]">
                {filteredFasteners.map((f) => {
                  const isLow = f.qty <= f.lowStockLevel;
                  return (
                    <tr key={f.id} className="hover:bg-[#292929]/30">
                      <td className="px-4 py-3 font-semibold text-white">
                        {f.typeIdentifier}
                      </td>
                      <td className="px-4 py-3 text-white">{f.alloy ?? '—'}</td>
                      <td className="px-4 py-3 text-[#A1A1A1]">{f.threadPitch ?? '—'}</td>
                      <td className="px-4 py-3 text-[#A1A1A1]">{f.screwLength ?? '—'}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          {canFasteners && (
                            <button
                              type="button"
                              onClick={() =>
                                adjustMutation.mutate({
                                  endpoint: `/api/inventory/fasteners/${f.id}`,
                                  body: { qty: Math.max(0, f.qty - 1) },
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#292929] text-white"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                          )}
                          <span className="w-8 text-center font-bold tabular-nums text-white">
                            {f.qty}
                          </span>
                          {canFasteners && (
                            <button
                              type="button"
                              onClick={() =>
                                adjustMutation.mutate({
                                  endpoint: `/api/inventory/fasteners/${f.id}`,
                                  body: { qty: f.qty + 1 },
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#292929] text-white"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {isLow ? <LowBadge /> : <StatusPill status="active" label="OK" />}
                      </td>
                      {canFasteners && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setFForm({
                                  typeIdentifier: f.typeIdentifier,
                                  alloy: f.alloy ?? '',
                                  threadPitch: f.threadPitch ?? '',
                                  screwLength: f.screwLength ?? '',
                                  qty: String(f.qty),
                                  lowStockLevel: String(f.lowStockLevel),
                                  driveType: f.driveType ?? '',
                                  sparesText: f.spares.join(', '),
                                });
                                setFastenerModal({
                                  open: true,
                                  category: 'fastener',
                                  editing: f,
                                });
                              }}
                              className="p-1.5 text-[#A1A1A1] hover:text-white"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  endpoint: `/api/inventory/fasteners/${f.id}`,
                                  label: f.typeIdentifier,
                                })
                              }
                              className="p-1.5 text-[#A1A1A1] hover:text-[#F87171]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {tab === 'misc' && (
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#333333] bg-[#151515] text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Spares</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">Status</th>
                  {canFasteners && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#333333]">
                {filteredMisc.map((f) => {
                  const isLow = f.qty <= f.lowStockLevel;
                  return (
                    <tr key={f.id} className="hover:bg-[#292929]/30">
                      <td className="px-4 py-3 font-semibold text-white">
                        {f.typeIdentifier}
                      </td>
                      <td className="px-4 py-3 text-[#A1A1A1]">
                        {f.spares.length > 0 ? f.spares.join(', ') : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          {canFasteners && (
                            <button
                              type="button"
                              onClick={() =>
                                adjustMutation.mutate({
                                  endpoint: `/api/inventory/fasteners/${f.id}`,
                                  body: { qty: Math.max(0, f.qty - 1) },
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#292929] text-white"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                          )}
                          <span className="w-8 text-center font-bold tabular-nums text-white">
                            {f.qty}
                          </span>
                          {canFasteners && (
                            <button
                              type="button"
                              onClick={() =>
                                adjustMutation.mutate({
                                  endpoint: `/api/inventory/fasteners/${f.id}`,
                                  body: { qty: f.qty + 1 },
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#292929] text-white"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {isLow ? <LowBadge /> : <StatusPill status="active" label="OK" />}
                      </td>
                      {canFasteners && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setFForm({
                                  typeIdentifier: f.typeIdentifier,
                                  alloy: f.alloy ?? '',
                                  threadPitch: f.threadPitch ?? '',
                                  screwLength: f.screwLength ?? '',
                                  qty: String(f.qty),
                                  lowStockLevel: String(f.lowStockLevel),
                                  driveType: f.driveType ?? '',
                                  sparesText: f.spares.join(', '),
                                });
                                setFastenerModal({
                                  open: true,
                                  category: 'misc',
                                  editing: f,
                                });
                              }}
                              className="p-1.5 text-[#A1A1A1] hover:text-white"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  endpoint: `/api/inventory/fasteners/${f.id}`,
                                  label: f.typeIdentifier,
                                })
                              }
                              className="p-1.5 text-[#A1A1A1] hover:text-[#F87171]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {tab === 'materials' && (
            <table className="w-full min-w-[840px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#333333] bg-[#151515] text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Material</th>
                  <th className="px-4 py-3">Grade &amp; Form</th>
                  <th className="px-4 py-3">Dimensions</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">Reorder Level</th>
                  <th className="px-4 py-3">Status</th>
                  {canMaterials && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#333333]">
                {filteredMaterials.map((m) => {
                  const isLow = m.quantityInStock <= m.reorderLevel;
                  return (
                    <tr key={m.id} className="hover:bg-[#292929]/30">
                      <td className="px-4 py-3 font-bold text-[#FF6600]">
                        {m.materialCode}
                      </td>
                      <td className="px-4 py-3 font-semibold text-white">{m.name}</td>
                      <td className="px-4 py-3 text-[#A1A1A1]">
                        {m.grade ?? '—'} · <span className="uppercase">{m.form}</span>
                      </td>
                      <td className="px-4 py-3 text-white">{m.dimensions ?? '—'}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          {canMaterials && (
                            <button
                              type="button"
                              onClick={() =>
                                adjustMutation.mutate({
                                  endpoint: `/api/inventory/materials/${m.id}`,
                                  body: {
                                    quantityInStock: Math.max(0, m.quantityInStock - 1),
                                  },
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#292929] text-white"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                          )}
                          <span className="min-w-[44px] text-center font-bold tabular-nums text-white">
                            {m.quantityInStock} {m.unit}
                          </span>
                          {canMaterials && (
                            <button
                              type="button"
                              onClick={() =>
                                adjustMutation.mutate({
                                  endpoint: `/api/inventory/materials/${m.id}`,
                                  body: { quantityInStock: m.quantityInStock + 1 },
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#292929] text-white"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[#A1A1A1]">
                        {m.reorderLevel} {m.unit}
                      </td>
                      <td className="px-4 py-3">
                        {isLow ? <LowBadge /> : <StatusPill status="active" label="OK" />}
                      </td>
                      {canMaterials && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setMForm({
                                  materialCode: m.materialCode,
                                  name: m.name,
                                  grade: m.grade ?? '',
                                  form: m.form,
                                  dimensions: m.dimensions ?? '',
                                  quantityInStock: String(m.quantityInStock),
                                  unit: m.unit,
                                  reorderLevel: String(m.reorderLevel),
                                  location: m.location ?? '',
                                  supplier: m.supplier ?? '',
                                });
                                setMaterialModal({ open: true, editing: m });
                              }}
                              className="p-1.5 text-[#A1A1A1] hover:text-white"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  endpoint: `/api/inventory/materials/${m.id}`,
                                  label: `${m.materialCode} ${m.name}`,
                                })
                              }
                              className="p-1.5 text-[#A1A1A1] hover:text-[#F87171]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </TerminalPanel>

      {/* Tool Type Modal */}
      <Modal
        open={toolTypeModal.open}
        title={toolTypeModal.editing ? 'Edit Tool Type' : 'Add Tool Type'}
        onClose={() => setToolTypeModal({ open: false, editing: null })}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveToolTypeMutation.mutate();
          }}
          className="space-y-3 text-xs"
        >
          <input
            type="text"
            required
            placeholder="Tool Type Name"
            value={ttForm.name}
            onChange={(e) => setTtForm({ ...ttForm, name: e.target.value })}
            className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-white"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="ISO Code (e.g. ISO P)"
              value={ttForm.isoCode}
              onChange={(e) => setTtForm({ ...ttForm, isoCode: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <input
              type="text"
              placeholder="Diameter"
              value={ttForm.diameter}
              onChange={(e) => setTtForm({ ...ttForm, diameter: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <input
              type="text"
              placeholder="Material"
              value={ttForm.material}
              onChange={(e) => setTtForm({ ...ttForm, material: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <input
              type="text"
              placeholder="Shank"
              value={ttForm.shank}
              onChange={(e) => setTtForm({ ...ttForm, shank: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <input
              type="number"
              min={0}
              placeholder="Qty"
              value={ttForm.qty}
              onChange={(e) => setTtForm({ ...ttForm, qty: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <input
              type="number"
              min={0}
              placeholder="Low Stock Threshold"
              value={ttForm.lowStockLevel}
              onChange={(e) => setTtForm({ ...ttForm, lowStockLevel: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
          </div>
          <select
            value={ttForm.status}
            onChange={(e) => setTtForm({ ...ttForm, status: e.target.value as ToolTypeStatus })}
            className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 uppercase text-white"
          >
            {TOOL_TYPE_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <textarea
            rows={2}
            placeholder="Inserts (one per line: CODE: shape)"
            value={ttForm.insertsText}
            onChange={(e) => setTtForm({ ...ttForm, insertsText: e.target.value })}
            className="w-full border border-[#333333] bg-[#292929] p-2.5 text-white"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setToolTypeModal({ open: false, editing: null })} className="min-h-[40px] border border-[#333333] bg-[#292929] px-4 uppercase text-[#A1A1A1]">Cancel</button>
            <button type="submit" className="min-h-[40px] bg-[#FF6600] px-4 font-bold uppercase text-white">Save</button>
          </div>
        </form>
      </Modal>

      {/* Tool Crib Modal */}
      <Modal
        open={toolModal.open}
        title={toolModal.editing ? 'Edit Tool' : 'Add Tool'}
        onClose={() => setToolModal({ open: false, editing: null })}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveToolMutation.mutate();
          }}
          className="space-y-3 text-xs"
        >
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Tool Code (T01)"
              value={tForm.toolCode}
              onChange={(e) => setTForm({ ...tForm, toolCode: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <select
              value={tForm.type}
              onChange={(e) => setTForm({ ...tForm, type: e.target.value as ToolCategory })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 uppercase text-white"
            >
              {TOOL_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c.replace('_', ' ')}</option>
              ))}
            </select>
          </div>
          <input
            type="text"
            required
            placeholder="Tool Name"
            value={tForm.name}
            onChange={(e) => setTForm({ ...tForm, name: e.target.value })}
            className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-white"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="Diameter"
              value={tForm.diameter}
              onChange={(e) => setTForm({ ...tForm, diameter: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <select
              value={tForm.material}
              onChange={(e) => setTForm({ ...tForm, material: e.target.value as ToolMaterial })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 uppercase text-white"
            >
              {TOOL_MATERIALS.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              placeholder="Quantity"
              value={tForm.quantity}
              onChange={(e) => setTForm({ ...tForm, quantity: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <select
              value={tForm.status}
              onChange={(e) => setTForm({ ...tForm, status: e.target.value as ToolStatus })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 uppercase text-white"
            >
              {TOOL_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              placeholder="Used Minutes"
              value={tForm.usedMinutes}
              onChange={(e) => setTForm({ ...tForm, usedMinutes: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <input
              type="number"
              min={1}
              placeholder="Expected Life Min"
              value={tForm.expectedLifeMinutes}
              onChange={(e) => setTForm({ ...tForm, expectedLifeMinutes: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
          </div>
          <input
            type="text"
            placeholder="Location (e.g. Crib A-06)"
            value={tForm.location}
            onChange={(e) => setTForm({ ...tForm, location: e.target.value })}
            className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-white"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setToolModal({ open: false, editing: null })} className="min-h-[40px] border border-[#333333] bg-[#292929] px-4 uppercase text-[#A1A1A1]">Cancel</button>
            <button type="submit" className="min-h-[40px] bg-[#FF6600] px-4 font-bold uppercase text-white">Save</button>
          </div>
        </form>
      </Modal>

      {/* Fastener / Misc Modal */}
      <Modal
        open={fastenerModal.open}
        title={`${fastenerModal.editing ? 'Edit' : 'Add'} ${fastenerModal.category === 'misc' ? 'Misc Item' : 'Fastener'}`}
        onClose={() => setFastenerModal({ open: false, category: 'fastener', editing: null })}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveFastenerMutation.mutate();
          }}
          className="space-y-3 text-xs"
        >
          <input
            type="text"
            required
            placeholder="Type Identifier / Item Name"
            value={fForm.typeIdentifier}
            onChange={(e) => setFForm({ ...fForm, typeIdentifier: e.target.value })}
            className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-white"
          />
          {fastenerModal.category === 'fastener' && (
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Alloy"
                value={fForm.alloy}
                onChange={(e) => setFForm({ ...fForm, alloy: e.target.value })}
                className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
              />
              <input
                type="text"
                placeholder="Thread Pitch"
                value={fForm.threadPitch}
                onChange={(e) => setFForm({ ...fForm, threadPitch: e.target.value })}
                className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
              />
              <input
                type="text"
                placeholder="Length"
                value={fForm.screwLength}
                onChange={(e) => setFForm({ ...fForm, screwLength: e.target.value })}
                className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
              />
              <select
                value={fForm.driveType}
                onChange={(e) => setFForm({ ...fForm, driveType: e.target.value as '' | FastenerDriveType })}
                className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 uppercase text-white"
              >
                <option value="">Drive Type (None)</option>
                {DRIVE_TYPES.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          )}
          <input
            type="text"
            placeholder="Spares (comma separated)"
            value={fForm.sparesText}
            onChange={(e) => setFForm({ ...fForm, sparesText: e.target.value })}
            className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-white"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="number"
              min={0}
              placeholder="Qty"
              value={fForm.qty}
              onChange={(e) => setFForm({ ...fForm, qty: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <input
              type="number"
              min={0}
              placeholder="Low Stock Threshold"
              value={fForm.lowStockLevel}
              onChange={(e) => setFForm({ ...fForm, lowStockLevel: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFastenerModal({ open: false, category: 'fastener', editing: null })} className="min-h-[40px] border border-[#333333] bg-[#292929] px-4 uppercase text-[#A1A1A1]">Cancel</button>
            <button type="submit" className="min-h-[40px] bg-[#FF6600] px-4 font-bold uppercase text-white">Save</button>
          </div>
        </form>
      </Modal>

      {/* Material Modal */}
      <Modal
        open={materialModal.open}
        title={materialModal.editing ? 'Edit Material' : 'Add Material'}
        onClose={() => setMaterialModal({ open: false, editing: null })}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveMaterialMutation.mutate();
          }}
          className="space-y-3 text-xs"
        >
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Material Code (MAT-...)"
              value={mForm.materialCode}
              onChange={(e) => setMForm({ ...mForm, materialCode: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <input
              type="text"
              placeholder="Grade"
              value={mForm.grade}
              onChange={(e) => setMForm({ ...mForm, grade: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
          </div>
          <input
            type="text"
            required
            placeholder="Material Name"
            value={mForm.name}
            onChange={(e) => setMForm({ ...mForm, name: e.target.value })}
            className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-white"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={mForm.form}
              onChange={(e) => setMForm({ ...mForm, form: e.target.value as MaterialForm })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 uppercase text-white"
            >
              {MATERIAL_FORMS.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Dimensions"
              value={mForm.dimensions}
              onChange={(e) => setMForm({ ...mForm, dimensions: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <input
              type="number"
              min={0}
              step="0.1"
              placeholder="Stock Qty"
              value={mForm.quantityInStock}
              onChange={(e) => setMForm({ ...mForm, quantityInStock: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <select
              value={mForm.unit}
              onChange={(e) => setMForm({ ...mForm, unit: e.target.value as MaterialUnit })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 uppercase text-white"
            >
              {MATERIAL_UNITS.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              step="0.1"
              placeholder="Reorder Level"
              value={mForm.reorderLevel}
              onChange={(e) => setMForm({ ...mForm, reorderLevel: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
            <input
              type="text"
              placeholder="Location"
              value={mForm.location}
              onChange={(e) => setMForm({ ...mForm, location: e.target.value })}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-3 text-white"
            />
          </div>
          <input
            type="text"
            placeholder="Supplier"
            value={mForm.supplier}
            onChange={(e) => setMForm({ ...mForm, supplier: e.target.value })}
            className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-white"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMaterialModal({ open: false, editing: null })} className="min-h-[40px] border border-[#333333] bg-[#292929] px-4 uppercase text-[#A1A1A1]">Cancel</button>
            <button type="submit" className="min-h-[40px] bg-[#FF6600] px-4 font-bold uppercase text-white">Save</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Inventory Item"
        message={`Permanently delete "${deleteTarget?.label ?? ''}"?`}
        confirmLabel="Delete"
        destructive
        isBusy={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.endpoint);
        }}
      />
    </div>
  );
}
