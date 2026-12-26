import { Hono } from 'hono';
import {
  AcknowledgeAlertSchema,
  AlertsQuerySchema,
  AssignAlertTechnicianSchema,
  CreatePersonnelNoteSchema,
  PersonnelNotesQuerySchema,
} from '@cnc/shared';
import { prisma } from '../lib/db.js';
import { emitSseEvent } from '../lib/events.js';
import {
  HttpError,
  isPrismaNotFoundError,
  parseJsonBody,
  parseQuery,
} from '../lib/http.js';
import {
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';

export const messagesRouter = new Hono<AppEnv>();

// ---- ALERTS ----
messagesRouter.get(
  '/alerts',
  requireAuth,
  requirePermission('notification_alerts'),
  async (c) => {
    const query = parseQuery(c, AlertsQuerySchema);
    const [alerts, unreadCount] = await Promise.all([
      prisma.alertMessage.findMany({
        where: {
          ...(query.priority ? { priority: query.priority } : {}),
          ...(query.includeDismissed ? {} : { dismissed: false }),
        },
        include: {
          machine: { select: { id: true, machineCode: true, name: true } },
          assignedTechnician: {
            select: { id: true, employeeCode: true, fullName: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.alertMessage.count({
        where: { isRead: false, dismissed: false },
      }),
    ]);

    return c.json({ alerts, unreadCount });
  },
);

messagesRouter.patch(
  '/alerts/:id/acknowledge',
  requireAuth,
  requirePermission('notification_alerts'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, AcknowledgeAlertSchema);
    try {
      const updated = await prisma.alertMessage.update({
        where: { id },
        data: { acknowledged: body.acknowledged, isRead: true },
      });
      emitSseEvent('alert.updated', id);
      return c.json(updated);
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'ALERT_NOT_FOUND', 'Alert not found.');
      }
      throw err;
    }
  },
);

messagesRouter.patch(
  '/alerts/:id/read',
  requireAuth,
  requirePermission('notification_alerts'),
  async (c) => {
    const id = c.req.param('id');
    try {
      const updated = await prisma.alertMessage.update({
        where: { id },
        data: { isRead: true },
      });
      emitSseEvent('alert.updated', id);
      return c.json(updated);
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'ALERT_NOT_FOUND', 'Alert not found.');
      }
      throw err;
    }
  },
);

messagesRouter.patch(
  '/alerts/:id/dismiss',
  requireAuth,
  requirePermission('notification_alerts'),
  async (c) => {
    const id = c.req.param('id');
    try {
      const updated = await prisma.alertMessage.update({
        where: { id },
        data: { dismissed: true, isRead: true },
      });
      emitSseEvent('alert.updated', id);
      return c.json(updated);
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'ALERT_NOT_FOUND', 'Alert not found.');
      }
      throw err;
    }
  },
);

messagesRouter.patch(
  '/alerts/:id/assign-technician',
  requireAuth,
  requirePermission('notification_alerts'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, AssignAlertTechnicianSchema);
    try {
      const updated = await prisma.alertMessage.update({
        where: { id },
        data: { assignedTechnicianId: body.technicianId },
      });
      emitSseEvent('alert.updated', id);
      return c.json(updated);
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'ALERT_NOT_FOUND', 'Alert not found.');
      }
      throw err;
    }
  },
);

// ---- PERSONNEL NOTES ----
messagesRouter.get(
  '/notes',
  requireAuth,
  requirePermission('personnel_note'),
  async (c) => {
    const query = parseQuery(c, PersonnelNotesQuerySchema);
    const notes = await prisma.personnelNote.findMany({
      where: {
        ...(query.employeeId ? { employeeId: query.employeeId } : {}),
        ...(query.category ? { category: query.category } : {}),
      },
      include: {
        employee: {
          select: { id: true, employeeCode: true, fullName: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return c.json(notes);
  },
);

messagesRouter.post(
  '/notes',
  requireAuth,
  requirePermission('personnel_note'),
  async (c) => {
    const auth = c.get('auth');
    const body = await parseJsonBody(c, CreatePersonnelNoteSchema);
    const employee = await prisma.employee.findUnique({
      where: { id: body.employeeId },
    });
    if (!employee) {
      throw new HttpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found.');
    }

    const created = await prisma.personnelNote.create({
      data: {
        employeeId: body.employeeId,
        category: body.category,
        note: body.note,
        authorId: auth.userId,
        authorName: auth.displayName,
      },
    });
    return c.json(created, 201);
  },
);

messagesRouter.delete(
  '/notes/:id',
  requireAuth,
  requirePermission('personnel_note'),
  async (c) => {
    const id = c.req.param('id');
    try {
      await prisma.personnelNote.delete({ where: { id } });
      return c.json({ ok: true });
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'NOTE_NOT_FOUND', 'Personnel note not found.');
      }
      throw err;
    }
  },
);
