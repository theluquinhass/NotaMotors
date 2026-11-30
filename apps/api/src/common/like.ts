/** Escapa curingas do LIKE para a busca do usuário ser literal. */
export const likeLiteral = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);
