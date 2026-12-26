import { useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ImagePlus,
  Maximize2,
  Search,
  Trash2,
} from 'lucide-react';
import { AuthImage } from '../components/AuthImage';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Modal } from '../components/Modal';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';
import { ApiError, apiClient } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import type {
  GalleryImageWithMachine,
  MachineWithRelations,
} from '../lib/types';

function detectImageResolution(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const res = `${img.naturalWidth}x${img.naturalHeight}`;
      URL.revokeObjectURL(url);
      resolve(res);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

export function GalleryPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const pushToast = (tone: 'success' | 'error' | 'info', message: string) =>
    notify(message, tone);
  const queryClient = useQueryClient();
  const canDelete = can('machine_management');

  const [search, setSearch] = useState('');
  const [machineFilter, setMachineFilter] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [lightboxImage, setLightboxImage] =
    useState<GalleryImageWithMachine | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<GalleryImageWithMachine | null>(null);

  // Upload form state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [detectedResolution, setDetectedResolution] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [machineId, setMachineId] = useState('');
  const [tagsText, setTagsText] = useState('');

  const machinesQuery = useQuery({
    queryKey: ['machines'],
    queryFn: () => apiClient.get<MachineWithRelations[]>('/api/machines'),
    enabled: can('machine_monitor'),
  });

  const galleryQuery = useQuery({
    queryKey: ['gallery', machineFilter, search],
    queryFn: () => {
      const params = new URLSearchParams();
      if (machineFilter) params.set('machineId', machineFilter);
      if (search.trim()) params.set('search', search.trim());
      const qs = params.toString();
      return apiClient.get<GalleryImageWithMachine[]>(
        `/api/gallery${qs ? `?${qs}` : ''}`,
      );
    },
  });

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    if (!file) {
      setDetectedResolution(null);
      return;
    }
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/, ''));
    }
    const res = await detectImageResolution(file);
    setDetectedResolution(res);
  };

  const uploadMutation = useMutation({
    mutationFn: () => {
      if (!selectedFile) throw new Error('Image file required');
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('title', title.trim() || selectedFile.name);
      if (detectedResolution) formData.append('resolution', detectedResolution);
      if (machineId) formData.append('machineId', machineId);
      if (tagsText.trim()) formData.append('tags', tagsText.trim());
      return apiClient.post<GalleryImageWithMachine>('/api/gallery', formData);
    },
    onSuccess: () => {
      pushToast('success', 'Image uploaded to gallery.');
      setUploadOpen(false);
      setSelectedFile(null);
      setDetectedResolution(null);
      setTitle('');
      setMachineId('');
      setTagsText('');
      void queryClient.invalidateQueries({ queryKey: ['gallery'] });
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Upload failed.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.delete<{ ok: boolean }>(`/api/gallery/${id}`),
    onSuccess: () => {
      pushToast('success', 'Image deleted.');
      setDeleteTarget(null);
      if (lightboxImage?.id === deleteTarget?.id) setLightboxImage(null);
      void queryClient.invalidateQueries({ queryKey: ['gallery'] });
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Delete failed.');
    },
  });

  const images = galleryQuery.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
            Tooling &amp; Resources // Visual Inspection
          </div>
          <h1 className="text-2xl font-bold tracking-wider text-white sm:text-[28px]">
            Picture Gallery
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          className="flex min-h-[44px] items-center justify-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white hover:bg-[#FF6600]/90"
        >
          <ImagePlus className="h-4 w-4" />
          Upload Photo
        </button>
      </div>

      {/* Filters */}
      <TerminalPanel className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#A1A1A1]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search photo title..."
              className="min-h-[44px] w-full border border-[#333333] bg-[#292929] pr-3 pl-9 text-xs text-white placeholder:text-[#A1A1A1]/60 focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter by machine"
            value={machineFilter}
            onChange={(e) => setMachineFilter(e.target.value)}
            className="min-h-[44px] border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none sm:w-56"
          >
            <option value="">All Machines</option>
            {(machinesQuery.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.machineCode} — {m.name}
              </option>
            ))}
          </select>
        </div>
      </TerminalPanel>

      {/* Gallery Grid */}
      {galleryQuery.isLoading ? (
        <TerminalPanel className="p-10 text-center text-xs text-[#A1A1A1]">
          Loading gallery images...
        </TerminalPanel>
      ) : images.length === 0 ? (
        <TerminalPanel className="p-10 text-center">
          <div className="text-sm font-bold text-white">No photos found</div>
          <p className="mt-1 text-xs text-[#A1A1A1]">
            Upload inspection photos, setup references, or tool wear captures.
          </p>
        </TerminalPanel>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {images.map((img) => (
            <TerminalPanel key={img.id} className="overflow-hidden">
              <button
                type="button"
                onClick={() => setLightboxImage(img)}
                className="group relative block aspect-video w-full overflow-hidden bg-[#151515]"
              >
                <AuthImage
                  src={img.resolvedUrl}
                  alt={img.title}
                  className="h-full w-full object-cover transition-transform group-hover:scale-105"
                  onRefreshUrl={() => galleryQuery.refetch()}
                />
                <span className="absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center border border-[#333333] bg-black/70 text-white opacity-80 group-hover:opacity-100">
                  <Maximize2 className="h-3.5 w-3.5" />
                </span>
                {img.resolution && (
                  <span className="absolute top-2 left-2 border border-[#22D3EE]/40 bg-black/80 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-[#22D3EE]">
                    {img.resolution}
                  </span>
                )}
              </button>
              <div className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="truncate text-xs font-bold text-white">
                    {img.title}
                  </h3>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(img)}
                      aria-label={`Delete ${img.title}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center border border-[#DC2626]/40 bg-[#DC2626]/10 text-[#F87171] hover:bg-[#DC2626]/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {img.machine && (
                    <span className="border border-[#FF6600]/30 bg-[#FF6600]/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[#FF6600]">
                      {img.machine.machineCode}
                    </span>
                  )}
                  {img.tags.map((tag) => (
                    <span
                      key={tag}
                      className="border border-[#333333] bg-[#292929] px-1.5 py-0.5 text-[10px] text-[#A1A1A1]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>
            </TerminalPanel>
          ))}
        </div>
      )}

      {/* Upload Modal */}
      <Modal
        open={uploadOpen}
        title="Upload Gallery Image"
        subtitle="MEDIA INGESTION"
        onClose={() => setUploadOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!selectedFile) return;
            uploadMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Image File (image/*, max 10 MB) *
            </label>
            <input
              type="file"
              accept="image/*"
              required
              onChange={(e) => void handleFileChange(e)}
              className="block w-full border border-[#333333] bg-[#292929] p-2 text-xs text-white file:mr-3 file:border-0 file:bg-[#FF6600] file:px-3 file:py-1.5 file:text-xs file:font-bold file:uppercase file:text-white"
            />
            {detectedResolution && (
              <div className="mt-1.5 text-[11px] text-[#22D3EE]">
                Detected Resolution: <strong>{detectedResolution}</strong>
              </div>
            )}
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Title *
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Spindle setup check..."
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Machine Tag
            </label>
            <select
              value={machineId}
              onChange={(e) => setMachineId(e.target.value)}
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            >
              <option value="">None</option>
              {(machinesQuery.data ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.machineCode} — {m.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Tags (comma-separated)
            </label>
            <input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="setup, fixture, inspection"
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              className="min-h-[44px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!selectedFile || uploadMutation.isPending}
              className="min-h-[44px] bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-50"
            >
              {uploadMutation.isPending ? 'Uploading...' : 'Upload'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Fullscreen Lightbox Modal */}
      <Modal
        open={Boolean(lightboxImage)}
        title={lightboxImage?.title ?? 'Photo'}
        subtitle={
          lightboxImage
            ? `${lightboxImage.machine?.machineCode ?? 'GENERAL'} // ${lightboxImage.resolution ?? 'ORIGINAL'}`
            : ''
        }
        onClose={() => setLightboxImage(null)}
        maxWidthClass="max-w-5xl"
      >
        {lightboxImage && (
          <div className="space-y-4">
            <div className="flex justify-center bg-[#151515] p-2">
              <AuthImage
                src={lightboxImage.resolvedUrl}
                alt={lightboxImage.title}
                className="max-h-[70vh] w-auto object-contain"
                onRefreshUrl={() => galleryQuery.refetch()}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {lightboxImage.resolution && (
                  <span className="border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-2 py-0.5 text-[10px] text-[#22D3EE]">
                    {lightboxImage.resolution}
                  </span>
                )}
                {lightboxImage.tags.map((tag) => (
                  <span
                    key={tag}
                    className="border border-[#333333] bg-[#292929] px-2 py-0.5 text-[10px] text-[#A1A1A1]"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
              {canDelete && (
                <button
                  type="button"
                  onClick={() => setDeleteTarget(lightboxImage)}
                  className="flex min-h-[40px] items-center gap-2 border border-[#DC2626]/40 bg-[#DC2626]/10 px-3 text-xs uppercase tracking-[0.14em] text-[#F87171] hover:bg-[#DC2626]/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Gallery Image"
        message={`Permanently delete "${deleteTarget?.title ?? ''}"?`}
        confirmLabel="Delete"
        destructive
        isBusy={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
