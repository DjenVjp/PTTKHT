import type { ObservedVehicleType } from "../../.local/prisma-client/enums";

export const UNASSIGNED_PROVINCE_CODES = new Set([13, 42, 44, 45, 46, 87, 91, 96]);

const COMMERCIAL_CAR_SERIES = new Set(["B", "E", "F", "H"]);

export const VIETNAM_VEHICLE_LABELS = {
  CAR: "Ô tô",
  MOTORCYCLE: "Xe mô tô, xe gắn máy",
  OTHER: "Xe máy điện",
  UNKNOWN: "Chưa xác định",
} satisfies Record<ObservedVehicleType, string>;

export const VIETNAM_PLATE_INPUT_REGEX = /^[a-zA-Z0-9Đđ .-]+$/;

export function normalizeVietnamPlate(plate: string): string {
  return plate
    .normalize("NFC")
    .replace(/[Đđ]/g, "D")
    .replace(/[\s.-]+/g, "")
    .toUpperCase();
}

export function isValidVietnamProvinceCode(code: string): boolean {
  if (!/^[1-9][0-9]$/.test(code)) return false;
  const numeric = Number(code);
  return numeric >= 11 && numeric <= 99 && !UNASSIGNED_PROVINCE_CODES.has(numeric);
}

export function isLegacySimV2Plate(plate: string): boolean {
  const normalized = normalizeVietnamPlate(plate);
  return /^SIMV2[A-Z0-9]{1,7}$/.test(normalized);
}

export function isLegacySimPlate(plate: string): boolean {
  const normalized = normalizeVietnamPlate(plate);
  return /^SIM[A-Z0-9]{1,9}$/.test(normalized);
}

type ParsedVietnamPlate = {
  province: string;
  series: string;
  digits: string;
  vehicleType: "CAR" | "MOTORCYCLE" | "OTHER";
};

function parseByType(rawOrNormalized: string, vehicleType: "CAR" | "MOTORCYCLE" | "OTHER"): ParsedVietnamPlate | null {
  const upper = rawOrNormalized
    .normalize("NFC")
    .trim()
    .replace(/[Đđ]/g, "D")
    .toUpperCase()
    .replace(/\s*-\s*/g, "-")
    .replace(/\s*\.\s*/g, ".")
    .replace(/\s+/g, " ");
  if (vehicleType === "CAR") {
    const match = /^([1-9][0-9])[\s-]?([A-Z])[\s-]?([0-9]{3}[.\s][0-9]{2}|[0-9]{4,5})$/.exec(upper);
    if (!match || !isValidVietnamProvinceCode(match[1])) return null;
    return { province: match[1], series: match[2], digits: match[3].replace(/[.\s]/g, ""), vehicleType: "CAR" };
  }
  if (vehicleType === "MOTORCYCLE") {
    const match = /^([1-9][0-9])[\s-]?([A-Z][A-Z0-9])[\s-]?([0-9]{3}[.\s][0-9]{2}|[0-9]{4,5})$/.exec(upper);
    if (!match || !isValidVietnamProvinceCode(match[1])) return null;
    return { province: match[1], series: match[2], digits: match[3].replace(/[.\s]/g, ""), vehicleType: "MOTORCYCLE" };
  }
  const match = /^([1-9][0-9])[\s-]?MD([0-9])[\s-]?([0-9]{3}[.\s][0-9]{2}|[0-9]{5})$/.exec(upper);
  if (!match || !isValidVietnamProvinceCode(match[1])) return null;
  return { province: match[1], series: `MĐ${match[2]}`, digits: match[3].replace(/[.\s]/g, ""), vehicleType: "OTHER" };
}

export function parseVietnamPlate(plate: string, vehicleType?: ObservedVehicleType): ParsedVietnamPlate | null {
  const trimmed = plate.trim();
  if (!trimmed || trimmed.length > 24 || !VIETNAM_PLATE_INPUT_REGEX.test(trimmed)) return null;

  if (vehicleType === "CAR" || vehicleType === "MOTORCYCLE" || vehicleType === "OTHER") {
    return parseByType(trimmed, vehicleType);
  }

  return parseByType(trimmed, "OTHER")
    ?? parseByType(trimmed, "CAR")
    ?? parseByType(trimmed, "MOTORCYCLE");
}

export function validateVietnamPlate(
  plate: string,
  vehicleType: ObservedVehicleType,
  options?: { allowLegacySim?: boolean; allowLegacySimV2?: boolean },
): { valid: true; normalized: string; formatted: string } | { valid: false; reason: string } {
  const trimmed = plate.trim();
  if (!trimmed || trimmed.length > 24 || !VIETNAM_PLATE_INPUT_REGEX.test(trimmed)) {
    return { valid: false, reason: "Biển kiểm soát chỉ gồm chữ cái, chữ số, khoảng trắng, dấu gạch nối hoặc dấu chấm." };
  }
  const normalized = normalizeVietnamPlate(trimmed);

  if (options?.allowLegacySim && isLegacySimPlate(normalized)) {
    return { valid: true, normalized, formatted: formatDisplayPlate(normalized, vehicleType) };
  }
  if (options?.allowLegacySimV2 && vehicleType === "CAR" && isLegacySimV2Plate(normalized)) {
    return { valid: true, normalized, formatted: formatDisplayPlate(normalized, "CAR") };
  }

  if (vehicleType === "UNKNOWN") {
    const anyParsed = parseVietnamPlate(trimmed);
    if (anyParsed) {
      return { valid: true, normalized, formatted: formatParsedPlate(anyParsed) };
    }
    if (/^[A-Z0-9]{3,12}$/.test(normalized)) {
      return { valid: true, normalized, formatted: trimmed.toUpperCase() };
    }
    return { valid: false, reason: "Biển kiểm soát chưa đúng định dạng." };
  }

  const provinceMatch = /^([0-9]{2})/.exec(normalized);
  if (provinceMatch && !isValidVietnamProvinceCode(provinceMatch[1])) {
    return { valid: false, reason: `Mã tỉnh/thành phố "${provinceMatch[1]}" không tồn tại trong hệ thống biển số Việt Nam.` };
  }

  const parsed = parseByType(trimmed, vehicleType);
  if (!parsed) {
    if (vehicleType === "CAR") {
      return { valid: false, reason: "Biển số ô tô có dạng 2 số tỉnh + 1 chữ + 4 hoặc 5 số (ví dụ: 30K-482.19, 15A-629.04)." };
    }
    if (vehicleType === "MOTORCYCLE") {
      return { valid: false, reason: "Biển số xe mô tô, xe gắn máy có dạng 2 số tỉnh + 2 ký tự sê-ri + 4 hoặc 5 số (ví dụ: 15G1-308.55, 29B1-642.18)." };
    }
    return { valid: false, reason: "Biển số xe máy điện có dạng 2 số tỉnh + MĐ + 1 số + 5 số (ví dụ: 15MĐ1-204.68)." };
  }

  return { valid: true, normalized, formatted: formatParsedPlate(parsed) };
}

function formatParsedPlate(parsed: ParsedVietnamPlate): string {
  const numericPart = parsed.digits.length === 5
    ? `${parsed.digits.slice(0, 3)}.${parsed.digits.slice(3)}`
    : parsed.digits;
  return `${parsed.province}${parsed.series}-${numericPart}`;
}

export function formatDisplayPlate(plate: string, vehicleType?: ObservedVehicleType): string {
  const normalized = normalizeVietnamPlate(plate);
  const simV2 = /^SIMV2([A-Z0-9]+)$/.exec(normalized);
  if (simV2) return `SIM-V2-${simV2[1]}`;

  if (vehicleType === "CAR" || vehicleType === "MOTORCYCLE" || vehicleType === "OTHER") {
    const parsed = parseByType(plate, vehicleType) ?? parseByType(normalized, vehicleType);
    if (parsed) return formatParsedPlate(parsed);
  }

  // Fallback inference when vehicleType is UNKNOWN or omitted:
  // Check electric motorbike (10 chars with MD), then 5-digit motorcycle (9 chars),
  // then 5-digit car (8 chars: 2 digits + 1 letter + 5 digits), then 4-digit motorcycle (2 digits + 2 letters + 4 digits, or 2 digits + letter+digit + 4 digits), then 4-digit car.
  const electric = parseByType(normalized, "OTHER");
  if (electric) return formatParsedPlate(electric);

  if (normalized.length === 9) {
    const moto5 = parseByType(normalized, "MOTORCYCLE");
    if (moto5) return formatParsedPlate(moto5);
  }
  if (normalized.length === 8) {
    const car5 = parseByType(normalized, "CAR");
    if (car5) return formatParsedPlate(car5);
    const moto4 = parseByType(normalized, "MOTORCYCLE");
    if (moto4) return formatParsedPlate(moto4);
  }
  if (normalized.length === 7) {
    const car4 = parseByType(normalized, "CAR");
    if (car4) return formatParsedPlate(car4);
  }

  return plate.trim().toUpperCase() || normalized;
}

export function inferVietnamPlateColor(plate: string, vehicleType: ObservedVehicleType): string {
  if (vehicleType === "CAR") {
    const parsed = parseByType(normalizeVietnamPlate(plate), "CAR");
    if (parsed && COMMERCIAL_CAR_SERIES.has(parsed.series)) {
      return "Nền màu vàng, chữ và số màu đen";
    }
  }
  return "Nền màu trắng, chữ và số màu đen";
}

export function isCommercialYellowPlate(plate: string, vehicleType: ObservedVehicleType): boolean {
  if (vehicleType !== "CAR") return false;
  const parsed = parseByType(normalizeVietnamPlate(plate), "CAR");
  return Boolean(parsed && COMMERCIAL_CAR_SERIES.has(parsed.series));
}
