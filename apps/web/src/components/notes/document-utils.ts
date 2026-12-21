import type { Block } from "@/lib/note-schema";

/**
 * Client-side mirror of the server's edit detection, used only to keep UI
 * confirmations in sync after a mutation. The server remains the authority.
 */
export function hasUserEdits(blocks: Block[]): boolean {
  for (const block of blocks) {
    if (block.editedByUser) return true;
    if (block.type === "list" && hasUserEdits(block.items)) return true;
    if (block.type === "collapsibleDetails" && hasUserEdits(block.content)) {
      return true;
    }
  }
  return false;
}
