export function formatBRL(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatPercent(value: number, digits = 4): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`;
}

export function formatFactor(value: number): string {
  const safe = Number.isFinite(value) ? value : 1;
  return safe.toLocaleString('pt-BR', {
    minimumFractionDigits: 6,
    maximumFractionDigits: 6,
  });
}

export function formatDateBR(isoDate: string): string {
  if (!isoDate) return '–';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatYMBR(ym: string): string {
  if (!ym || !ym.includes('-')) return ym || '–';
  const [y, m] = ym.split('-');
  return `${m}/${y}`;
}

export function maskCNJ(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 20);
  let out = digits;
  if (digits.length > 7) out = `${digits.slice(0, 7)}-${digits.slice(7)}`;
  if (digits.length > 9) out = `${out.slice(0, 10)}.${digits.slice(9)}`;
  if (digits.length > 13) out = `${out.slice(0, 15)}.${digits.slice(13)}`;
  if (digits.length > 14) out = `${out.slice(0, 17)}.${digits.slice(14)}`;
  if (digits.length > 16) out = `${out.slice(0, 20)}.${digits.slice(16)}`;
  return out;
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function downloadFile(filename: string, content: string, mime = 'application/json') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
