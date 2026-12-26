import type { JobToolingResolved } from '@cnc/shared';
import type { Tool } from '../generated/prisma/client.js';

export function formatJobTooling(
  links: Array<{ notes: string | null; tool: Tool }>,
): JobToolingResolved[] {
  return links.map(({ notes, tool }) => {
    const parts: string[] = [];
    if (tool.diameter) parts.push(tool.diameter);
    if (tool.material) parts.push(tool.material);
    if (tool.coating) parts.push(tool.coating);
    const detail = parts.length > 0 ? parts.join(' • ') : null;
    const available =
      tool.quantity > 0 &&
      (tool.status === 'available' || tool.status === 'in_use');
    return {
      toolId: tool.id,
      toolCode: tool.toolCode,
      name: tool.name,
      detail,
      status: tool.status,
      available,
      notes,
    };
  });
}
