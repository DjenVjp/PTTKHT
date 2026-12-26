import sharp from "sharp";
import { isCommercialYellowPlate, parseVietnamPlate } from "../../../src/shared/vietnam-plate";
import { formatVietnamDateTimeSeconds } from "../../../src/shared/vietnam-time";
import type { Fixture } from "./catalog";

export const EVIDENCE_WIDTH = 1280;
export const EVIDENCE_HEIGHT = 720;

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

const hudCameraLabels: Record<string, string> = {
  "V2-B0": "HN-TDH-01",
  "HN-CHUONGDUONG": "HN-CD-01",
  "HN-NGUYENTRAI": "HN-NT-02",
  "HN-GIAIPHONG": "HN-GP-03",
  "HN-PHAMVANDONG": "HN-PVD-04",
  "HN-VOVANKIET": "HN-VVK-05",
};

type SceneKind =
  | "RED_LIGHT"
  | "SPEEDING"
  | "WRONG_LANE"
  | "ILLEGAL_PARKING"
  | "NO_SEATBELT"
  | "NO_HELMET"
  | "WRONG_WAY";

type Telemetry = {
  scene: SceneKind;
  tag: string;
  headline: string;
  detail: string;
  accent: string;
  speedLimit?: number;
  speedMeasured?: number;
};

function hudTelemetry(fixture: Fixture, index: number): Telemetry {
  switch (fixture.typeCode) {
    case "DEMO-B2-SPEED":
      return {
        scene: "SPEEDING",
        tag: "ĐO TỐC ĐỘ · QUÁ TỐC ĐỘ",
        headline: "68 / 60 km/h",
        detail: "Ô tô vượt quá 8 km/h so với giới hạn",
        accent: "#f87171",
        speedLimit: 60,
        speedMeasured: 68,
      };
    case "HN-CAR-SPEED": {
      const measured = 72 + (index % 7);
      return {
        scene: "SPEEDING",
        tag: "ĐO TỐC ĐỘ · QUÁ TỐC ĐỘ",
        headline: `${measured} / 60 km/h`,
        detail: "Ô tô chạy quá tốc độ từ 10–20 km/h",
        accent: "#f87171",
        speedLimit: 60,
        speedMeasured: measured,
      };
    }
    case "HN-MOTO-SPEED": {
      const measured = 62 + (index % 6);
      return {
        scene: "SPEEDING",
        tag: "ĐO TỐC ĐỘ · QUÁ TỐC ĐỘ",
        headline: `${measured} / 50 km/h`,
        detail: "Xe mô tô chạy quá tốc độ quy định",
        accent: "#f87171",
        speedLimit: 50,
        speedMeasured: measured,
      };
    }
    case "HN-EBIKE-SPEED": {
      const measured = 42 + (index % 5);
      return {
        scene: "SPEEDING",
        tag: "ĐO TỐC ĐỘ · QUÁ TỐC ĐỘ",
        headline: `${measured} / 30 km/h`,
        detail: "Xe máy điện chạy quá tốc độ quy định",
        accent: "#f87171",
        speedLimit: 30,
        speedMeasured: measured,
      };
    }
    case "V2-OTHER":
      return {
        scene: "RED_LIGHT",
        tag: "VI PHẠM TÍN HIỆU ĐÈN",
        headline: "VƯỢT ĐÈN ĐỎ",
        detail: "Không chấp hành hiệu lệnh đèn giao thông",
        accent: "#f87171",
      };
    case "HN-CAR-LANE":
      return {
        scene: "WRONG_LANE",
        tag: "VI PHẠM PHẦN/LÀN ĐƯỜNG",
        headline: "SAI LÀN · ĐÈ VẠCH LIỀN",
        detail: "Đi không đúng phần đường, làn đường quy định",
        accent: "#fbbf24",
      };
    case "HN-CAR-PARK":
      return {
        scene: "ILLEGAL_PARKING",
        tag: "VI PHẠM DỪNG, ĐỖ XE",
        headline: "ĐỖ XE NƠI CẤM (P.130)",
        detail: "Dừng, đỗ tại khu vực có biển cấm dừng và đỗ",
        accent: "#fbbf24",
      };
    case "HN-CAR-BELT":
      return {
        scene: "NO_SEATBELT",
        tag: "VI PHẠM AN TOÀN CABIN",
        headline: "KHÔNG THẮT DÂY ĐAI",
        detail: "Người lái không thắt dây an toàn khi đang chạy",
        accent: "#fbbf24",
      };
    case "HN-MOTO-HELMET":
      return {
        scene: "NO_HELMET",
        tag: "VI PHẠM AN TOÀN",
        headline: "KHÔNG MŨ BẢO HIỂM",
        detail: "Người đi xe mô tô không đội mũ bảo hiểm",
        accent: "#fbbf24",
      };
    case "HN-EBIKE-HELMET":
      return {
        scene: "NO_HELMET",
        tag: "VI PHẠM AN TOÀN",
        headline: "KHÔNG MŨ BẢO HIỂM",
        detail: "Người đi xe máy điện không đội mũ bảo hiểm",
        accent: "#fbbf24",
      };
    case "HN-MOTO-WRONG":
      return {
        scene: "WRONG_WAY",
        tag: "VI PHẠM CHIỀU LƯU THÔNG",
        headline: "ĐI NGƯỢC CHIỀU (P.102)",
        detail: "Đi ngược chiều của đường một chiều",
        accent: "#f87171",
      };
    default:
      return {
        scene: "RED_LIGHT",
        tag: "PHÁT HIỆN VI PHẠM",
        headline: "GHI NHẬN HÌNH ẢNH",
        detail: "Đang đối chiếu hành vi vi phạm",
        accent: "#93c5fd",
      };
  }
}

type VehicleStyle = {
  kind: "SEDAN" | "TAXI" | "CARGO_VAN" | "MOTORCYCLE" | "EBIKE";
  badge: string;
  bodyColor: string;
  yellowPlate: boolean;
  plateBg: string;
  plateBorder: string;
};

function resolveVehicleStyle(fixture: Fixture, index: number): VehicleStyle {
  const carColors = ["#33495e", "#4b5e6e", "#6d5244", "#3b5651", "#5a5c68", "#7d3c3e", "#dce3ea"];
  const motoColors = ["#8f2d34", "#27476e", "#2d3748", "#2f6154", "#6b3d70"];
  const ebikeColors = ["#0f766e", "#0284c7", "#0d9488", "#2563eb"];

  const yellowPlate = isCommercialYellowPlate(fixture.plate, fixture.vehicleType);
  const plateBg = yellowPlate ? "#facc15" : "#f8fafc";
  const plateBorder = yellowPlate ? "#854d0e" : "#1e293b";

  if (fixture.vehicleType === "OTHER") {
    return {
      kind: "EBIKE",
      badge: "XE MÁY ĐIỆN",
      bodyColor: ebikeColors[index % ebikeColors.length],
      yellowPlate: false,
      plateBg,
      plateBorder,
    };
  }
  if (fixture.vehicleType === "MOTORCYCLE") {
    return {
      kind: "MOTORCYCLE",
      badge: "XE MÔ TÔ",
      bodyColor: motoColors[index % motoColors.length],
      yellowPlate: false,
      plateBg,
      plateBorder,
    };
  }
  const parsed = parseVietnamPlate(fixture.plate, "CAR");
  if (yellowPlate && parsed?.series === "H") {
    return {
      kind: "CARGO_VAN",
      badge: "Ô TÔ TẢI · BIỂN VÀNG",
      bodyColor: "#e2e8f0",
      yellowPlate: true,
      plateBg,
      plateBorder,
    };
  }
  if (yellowPlate) {
    return {
      kind: "TAXI",
      badge: "Ô TÔ KD · BIỂN VÀNG",
      bodyColor: "#cbd5e1",
      yellowPlate: true,
      plateBg,
      plateBorder,
    };
  }
  return {
    kind: "SEDAN",
    badge: "Ô TÔ · BIỂN TRẮNG",
    bodyColor: carColors[index % carColors.length],
    yellowPlate: false,
    plateBg,
    plateBorder,
  };
}

type Rect = { x: number; y: number; w: number; h: number };

type DrawnVehicle = {
  svg: string;
  plateRect: Rect;
  bodyRect: Rect;
  headAnchor?: { x: number; y: number };
  cabinAnchor?: { x: number; y: number };
};

function drawVehicleRear(style: VehicleStyle, plateText: string, wearingHelmet: boolean): DrawnVehicle {
  if (style.kind === "CARGO_VAN") {
    const plateRect = { x: 64, y: 186, w: 112, h: 28 };
    const svg = `
      <ellipse cx="120" cy="232" rx="108" ry="16" fill="#0f172a" fill-opacity="0.38"/>
      <rect x="26" y="196" width="28" height="36" rx="7" fill="#181c20"/>
      <rect x="186" y="196" width="28" height="36" rx="7" fill="#181c20"/>
      <rect x="16" y="12" width="208" height="156" rx="10" fill="${style.bodyColor}" stroke="#64748b" stroke-width="2.5"/>
      <rect x="26" y="24" width="90" height="132" rx="4" fill="#f1f5f9" stroke="#94a3b8" stroke-width="1.5"/>
      <rect x="124" y="24" width="90" height="132" rx="4" fill="#f1f5f9" stroke="#94a3b8" stroke-width="1.5"/>
      <line x1="120" y1="16" x2="120" y2="164" stroke="#64748b" stroke-width="2.5"/>
      <rect x="108" y="88" width="6" height="24" rx="2" fill="#475569"/>
      <rect x="126" y="88" width="6" height="24" rx="2" fill="#475569"/>
      <rect x="20" y="148" width="200" height="14" fill="#dc2626"/>
      <path d="M24 148h24l-8 14H20zm48 0h24l-8 14H64zm48 0h24l-8 14h-24zm48 0h24l-8 14h-24z" fill="#f8fafc"/>
      <rect x="14" y="168" width="212" height="46" rx="8" fill="#334155"/>
      <rect x="22" y="176" width="32" height="14" rx="3" fill="#ef4444"/>
      <rect x="186" y="176" width="32" height="14" rx="3" fill="#ef4444"/>
      <rect x="22" y="193" width="24" height="8" rx="2" fill="#f59e0b"/>
      <rect x="194" y="193" width="24" height="8" rx="2" fill="#f59e0b"/>
      <rect x="${plateRect.x}" y="${plateRect.y}" width="${plateRect.w}" height="${plateRect.h}" rx="3" fill="${style.plateBg}" stroke="${style.plateBorder}" stroke-width="2"/>
      <text x="${plateRect.x + plateRect.w / 2}" y="${plateRect.y + 19.5}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="14.5" fill="#111827">${plateText}</text>
    `;
    return { svg, plateRect, bodyRect: { x: 10, y: 8, w: 220, h: 226 } };
  }

  if (style.kind === "SEDAN" || style.kind === "TAXI") {
    const plateRect = { x: 64, y: 152, w: 112, h: 27 };
    const taxiRoof = style.kind === "TAXI"
      ? `<rect x="86" y="14" width="68" height="20" rx="5" fill="#facc15" stroke="#854d0e" stroke-width="1.8"/>
         <text x="120" y="28.5" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="11" fill="#111827">TAXI</text>`
      : "";
    const taxiStripe = style.kind === "TAXI"
      ? `<rect x="20" y="128" width="200" height="7" fill="#0f172a"/>
         <path d="M26 128h14v7H26zm28 0h14v7H54zm28 0h14v7H82zm28 0h14v7h-14zm28 0h14v7h-14zm28 0h14v7h-14zm28 0h14v7h-14z" fill="#facc15"/>`
      : "";
    const svg = `
      <ellipse cx="120" cy="206" rx="106" ry="15" fill="#0f172a" fill-opacity="0.38"/>
      <rect x="24" y="168" width="30" height="36" rx="7" fill="#181c20"/>
      <rect x="186" y="168" width="30" height="36" rx="7" fill="#181c20"/>
      <rect x="6" y="84" width="18" height="12" rx="4" fill="${style.bodyColor}" stroke="#1e293b" stroke-width="1.2"/>
      <rect x="216" y="84" width="18" height="12" rx="4" fill="${style.bodyColor}" stroke="#1e293b" stroke-width="1.2"/>
      ${taxiRoof}
      <path d="M44 82 L64 34 H176 L196 82 Z" fill="${style.bodyColor}" stroke="#1e293b" stroke-width="2"/>
      <path d="M56 76 L71 42 H169 L184 76 Z" fill="#1f3442"/>
      <path d="M68 46 L112 46 L94 72 L61 72 Z" fill="#648396" fill-opacity="0.32"/>
      <rect x="14" y="78" width="212" height="114" rx="22" fill="${style.bodyColor}" stroke="#1e293b" stroke-width="2"/>
      <rect x="24" y="138" width="192" height="48" rx="12" fill="#1e293b" fill-opacity="0.18"/>
      ${taxiStripe}
      <rect x="22" y="102" width="44" height="18" rx="5" fill="#dc2626"/>
      <rect x="26" y="106" width="18" height="8" rx="2" fill="#fca5a5"/>
      <rect x="174" y="102" width="44" height="18" rx="5" fill="#dc2626"/>
      <rect x="196" y="106" width="18" height="8" rx="2" fill="#fca5a5"/>
      <rect x="96" y="96" width="48" height="6" rx="3" fill="#e2e8f0" fill-opacity="0.75"/>
      <rect x="${plateRect.x}" y="${plateRect.y}" width="${plateRect.w}" height="${plateRect.h}" rx="3" fill="${style.plateBg}" stroke="${style.plateBorder}" stroke-width="2"/>
      <text x="${plateRect.x + plateRect.w / 2}" y="${plateRect.y + 19}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="14.5" fill="#111827">${plateText}</text>
    `;
    return { svg, plateRect, bodyRect: { x: 8, y: 16, w: 224, h: 192 } };
  }

  const isEbike = style.kind === "EBIKE";
  const plateRect = { x: 24, y: 170, w: 96, h: 28 };
  const headSvg = wearingHelmet
    ? `<circle cx="72" cy="54" r="24" fill="${isEbike ? "#f1f5f9" : "#1e293b"}" stroke="#0f172a" stroke-width="2"/>
       <path d="M52 50 C54 34 90 34 92 50" fill="${isEbike ? "#38bdf8" : "#dc2626"}" fill-opacity="0.8"/>
       <rect x="54" y="68" width="36" height="8" rx="4" fill="#334155"/>`
    : `<rect x="64" y="70" width="16" height="12" rx="4" fill="#d9ad8b"/>
       <circle cx="51" cy="58" r="4" fill="#d9ad8b"/>
       <circle cx="93" cy="58" r="4" fill="#d9ad8b"/>
       <circle cx="72" cy="56" r="20" fill="#18181b" stroke="#09090b" stroke-width="1.5"/>
       <path d="M56 64 Q72 76 88 64 L85 73 Q72 78 59 73 Z" fill="#d9ad8b"/>
       <path d="M58 46 C64 38 80 38 86 46" fill="none" stroke="#3f3f46" stroke-width="2.5"/>`;

  const bodyDetail = isEbike
    ? `<rect x="56" y="138" width="32" height="68" rx="14" fill="#1e293b"/>
       <path d="M40 120 Q72 108 104 120 L98 168 Q72 178 46 168 Z" fill="${style.bodyColor}" stroke="#0f172a" stroke-width="2"/>
       <rect x="50" y="148" width="44" height="10" rx="4" fill="#34d399"/>
       <text x="72" y="156" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="8.5" fill="#064e3b">EV</text>`
    : `<rect x="58" y="136" width="28" height="74" rx="12" fill="#111827"/>
       <rect x="94" y="148" width="12" height="44" rx="4" fill="#475569" stroke="#1e293b" stroke-width="1.5"/>
       <path d="M42 114 L72 104 L102 114 L92 168 L72 176 L52 168 Z" fill="${style.bodyColor}" stroke="#0f172a" stroke-width="2"/>
       <rect x="54" y="138" width="36" height="11" rx="4" fill="#ef4444"/>`;

  const svg = `
    <ellipse cx="72" cy="214" rx="42" ry="11" fill="#0f172a" fill-opacity="0.35"/>
    <rect x="18" y="76" width="108" height="9" rx="4" fill="#1e293b"/>
    <circle cx="20" cy="70" r="7" fill="#334155" stroke="#94a3b8" stroke-width="1.5"/>
    <circle cx="124" cy="70" r="7" fill="#334155" stroke="#94a3b8" stroke-width="1.5"/>
    <path d="M36 92 C36 74 108 74 108 92 L100 132 H44 Z" fill="${isEbike ? "#334155" : "#1e3a5f"}" stroke="#0f172a" stroke-width="1.8"/>
    ${headSvg}
    ${bodyDetail}
    <rect x="${plateRect.x}" y="${plateRect.y}" width="${plateRect.w}" height="${plateRect.h}" rx="3" fill="${style.plateBg}" stroke="${style.plateBorder}" stroke-width="2"/>
    <text x="${plateRect.x + plateRect.w / 2}" y="${plateRect.y + 19}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="11.5" fill="#111827">${plateText}</text>
  `;
  return {
    svg,
    plateRect,
    bodyRect: { x: 14, y: 26, w: 116, h: 188 },
    headAnchor: { x: 72, y: 54 },
  };
}

function drawCarFrontNoSeatbelt(style: VehicleStyle, plateText: string): DrawnVehicle {
  const plateRect = { x: 78, y: 204, w: 124, h: 30 };
  const isVan = style.kind === "CARGO_VAN";
  const roofTopY = isVan ? 14 : 34;
  const taxiRoof = style.kind === "TAXI"
    ? `<rect x="104" y="10" width="72" height="22" rx="5" fill="#facc15" stroke="#854d0e" stroke-width="1.8"/>
       <text x="140" y="25" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="11.5" fill="#111827">TAXI</text>`
    : "";
  const svg = `
    <ellipse cx="140" cy="252" rx="124" ry="18" fill="#0f172a" fill-opacity="0.4"/>
    <rect x="26" y="210" width="36" height="40" rx="8" fill="#181c20"/>
    <rect x="218" y="210" width="36" height="40" rx="8" fill="#181c20"/>
    <rect x="6" y="114" width="22" height="16" rx="5" fill="${style.bodyColor}" stroke="#1e293b" stroke-width="1.5"/>
    <rect x="252" y="114" width="22" height="16" rx="5" fill="${style.bodyColor}" stroke="#1e293b" stroke-width="1.5"/>
    ${taxiRoof}
    <path d="M40 124 L62 ${roofTopY} H218 L240 124 Z" fill="${style.bodyColor}" stroke="#1e293b" stroke-width="2.2"/>
    <path d="M52 118 L70 ${roofTopY + 14} H210 L228 118 Z" fill="#b7d4e5" stroke="#1e293b" stroke-width="2"/>
    <!-- Interior cabin seats & steering wheel (driver on viewer-right = car left side in Vietnam) -->
    <rect x="74" y="${roofTopY + 34}" width="44" height="62" rx="8" fill="#475569" fill-opacity="0.55"/>
    <rect x="152" y="${roofTopY + 34}" width="52" height="64" rx="8" fill="#334155" fill-opacity="0.65"/>
    <!-- Unbuckled driver silhouette clearly visible through clear windshield -->
    <circle cx="178" cy="${roofTopY + 46}" r="13" fill="#d9ad8b" stroke="#644533" stroke-width="1.2"/>
    <path d="M165 ${roofTopY + 44} C166 ${roofTopY + 28} 190 ${roofTopY + 28} 191 ${roofTopY + 44} C186 ${roofTopY + 38} 170 ${roofTopY + 38} 165 ${roofTopY + 44} Z" fill="#18181b"/>
    <path d="M156 116 C158 92 198 92 200 116 Z" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.2"/>
    <!-- Steering wheel in front of driver -->
    <ellipse cx="178" cy="108" rx="18" ry="8" fill="none" stroke="#0f172a" stroke-width="3.5"/>
    <!-- Missing seatbelt highlight directly over driver chest -->
    <line x1="194" y1="90" x2="162" y2="115" stroke="#ef4444" stroke-width="3" stroke-dasharray="5 4"/>
    <rect x="148" y="${roofTopY + 26}" width="62" height="86" rx="5" fill="none" stroke="#f59e0b" stroke-width="2.5"/>
    <!-- Hood & Front Fascia -->
    <rect x="16" y="120" width="248" height="114" rx="22" fill="${style.bodyColor}" stroke="#1e293b" stroke-width="2.2"/>
    <path d="M40 124 H240 L228 164 H52 Z" fill="#ffffff" fill-opacity="0.1"/>
    <rect x="28" y="162" width="48" height="22" rx="6" fill="#fef08a" stroke="#ca8a04" stroke-width="1.5"/>
    <rect x="204" y="162" width="48" height="22" rx="6" fill="#fef08a" stroke="#ca8a04" stroke-width="1.5"/>
    <rect x="88" y="164" width="104" height="28" rx="6" fill="#1e293b"/>
    <line x1="94" y1="173" x2="186" y2="173" stroke="#64748b" stroke-width="2"/>
    <line x1="94" y1="183" x2="186" y2="183" stroke="#64748b" stroke-width="2"/>
    <rect x="${plateRect.x}" y="${plateRect.y}" width="${plateRect.w}" height="${plateRect.h}" rx="3" fill="${style.plateBg}" stroke="${style.plateBorder}" stroke-width="2"/>
    <text x="${plateRect.x + plateRect.w / 2}" y="${plateRect.y + 21}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="16" fill="#111827">${plateText}</text>
  `;
  return {
    svg,
    plateRect,
    bodyRect: { x: 10, y: roofTopY, w: 260, h: 242 - roofTopY },
    cabinAnchor: { x: 210, y: roofTopY + 62 },
  };
}

function drawTwoWheelerFront(style: VehicleStyle, plateText: string): DrawnVehicle {
  const isEbike = style.kind === "EBIKE";
  const plateRect = { x: 26, y: 174, w: 92, h: 26 };
  const svg = `
    <ellipse cx="72" cy="216" rx="44" ry="12" fill="#0f172a" fill-opacity="0.38"/>
    <ellipse cx="72" cy="226" rx="58" ry="20" fill="#fef08a" fill-opacity="0.28"/>
    <rect x="60" y="148" width="24" height="66" rx="10" fill="#111827"/>
    <rect x="18" y="74" width="108" height="9" rx="4" fill="#1e293b"/>
    <circle cx="22" cy="66" r="7" fill="#334155" stroke="#94a3b8" stroke-width="1.5"/>
    <circle cx="122" cy="66" r="7" fill="#334155" stroke="#94a3b8" stroke-width="1.5"/>
    <path d="M38 92 C38 74 106 74 106 92 L100 128 H44 Z" fill="${isEbike ? "#334155" : "#1e3a5f"}" stroke="#0f172a" stroke-width="1.8"/>
    <circle cx="72" cy="52" r="22" fill="${isEbike ? "#f1f5f9" : "#1e293b"}" stroke="#0f172a" stroke-width="2"/>
    <rect x="55" y="47" width="34" height="14" rx="6" fill="#38bdf8" fill-opacity="0.72" stroke="#0f172a" stroke-width="1.2"/>
    <path d="M44 106 Q72 96 100 106 L94 166 Q72 174 50 166 Z" fill="${style.bodyColor}" stroke="#0f172a" stroke-width="2"/>
    <circle cx="72" cy="126" r="14" fill="#fef08a" stroke="#eab308" stroke-width="2"/>
    <circle cx="72" cy="126" r="8" fill="#ffffff"/>
    ${isEbike ? `<rect x="52" y="148" width="40" height="10" rx="4" fill="#34d399"/>
      <text x="72" y="156" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="8.5" fill="#064e3b">EV</text>` : ""}
    <rect x="${plateRect.x}" y="${plateRect.y}" width="${plateRect.w}" height="${plateRect.h}" rx="3" fill="${style.plateBg}" stroke="${style.plateBorder}" stroke-width="2"/>
    <text x="${plateRect.x + plateRect.w / 2}" y="${plateRect.y + 17.5}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="11" fill="#111827">${plateText}</text>
  `;
  return { svg, plateRect, bodyRect: { x: 14, y: 24, w: 116, h: 192 } };
}

function drawUrbanHorizon(skyId: string): string {
  return `
    <rect width="1280" height="175" fill="url(#${skyId})"/>
    <!-- Hanoi urban skyline silhouette -->
    <rect x="0" y="112" width="76" height="63" fill="#64748b"/>
    <rect x="82" y="92" width="64" height="83" fill="#52606d"/>
    <rect x="154" y="118" width="90" height="57" fill="#6b7a88"/>
    <rect x="256" y="100" width="72" height="75" fill="#5b6977"/>
    <rect x="944" y="96" width="84" height="79" fill="#5b6977"/>
    <rect x="1036" y="84" width="74" height="91" fill="#4f5d6b"/>
    <rect x="1118" y="106" width="82" height="69" fill="#64748b"/>
    <rect x="1206" y="94" width="74" height="81" fill="#52606d"/>
    <!-- Roadside greenery -->
    <ellipse cx="42" cy="170" rx="52" ry="22" fill="#476347"/>
    <ellipse cx="145" cy="172" rx="48" ry="18" fill="#516f4f"/>
    <ellipse cx="1145" cy="170" rx="54" ry="22" fill="#476347"/>
    <ellipse cx="1238" cy="168" rx="52" ry="24" fill="#3f5a40"/>
  `;
}

function buildRedLightScene(style: VehicleStyle, plateText: string, index: number): string {
  const isTwoWheel = style.kind === "MOTORCYCLE" || style.kind === "EBIKE";
  const vehicle = drawVehicleRear(style, plateText, true);
  const offsetX = isTwoWheel ? 510 + (index % 3) * 32 : 445 + (index % 3) * 28;
  const offsetY = isTwoWheel ? 255 : 262;
  const countdown = 14 + (index % 11);

  const rx = offsetX + vehicle.plateRect.x - 6;
  const ry = offsetY + vehicle.plateRect.y - 6;
  const rw = vehicle.plateRect.w + 12;
  const rh = vehicle.plateRect.h + 12;

  const bx = offsetX + vehicle.bodyRect.x - 10;
  const by = offsetY + vehicle.bodyRect.y - 10;
  const bw = vehicle.bodyRect.w + 20;
  const bh = vehicle.bodyRect.h + 20;
  const centerX = offsetX + vehicle.bodyRect.x + vehicle.bodyRect.w / 2;

  return `
    ${drawUrbanHorizon("sky")}
    <!-- Sidewalks & intersection curbs -->
    <rect y="175" width="1280" height="545" fill="#7d848a"/>
    <!-- Cross street (horizontal) -->
    <rect x="0" y="182" width="1280" height="106" fill="#464d52"/>
    <line x1="0" y1="235" x2="1280" y2="235" stroke="#e5c86b" stroke-width="4" stroke-dasharray="34 26"/>
    <!-- Main vertical street entering intersection -->
    <path d="M230 175 H1050 L1245 720 H35 Z" fill="url(#asphalt)"/>
    <path d="M250 175 L64 720 M1030 175 L1216 720" stroke="#e7e4d8" stroke-width="5"/>
    <line x1="640" y1="450" x2="640" y2="720" stroke="#e5c86b" stroke-width="5" stroke-dasharray="32 24"/>
    <!-- Zebra pedestrian crossing -->
    <g fill="#e8e5da">
      <rect x="255" y="302" width="42" height="82" rx="2"/>
      <rect x="330" y="302" width="42" height="82" rx="2"/>
      <rect x="405" y="302" width="42" height="82" rx="2"/>
      <rect x="480" y="302" width="42" height="82" rx="2"/>
      <rect x="555" y="302" width="42" height="82" rx="2"/>
      <rect x="630" y="302" width="42" height="82" rx="2"/>
      <rect x="705" y="302" width="42" height="82" rx="2"/>
      <rect x="780" y="302" width="42" height="82" rx="2"/>
      <rect x="855" y="302" width="42" height="82" rx="2"/>
      <rect x="930" y="302" width="42" height="82" rx="2"/>
    </g>
    <!-- Bold white stop line + red enforcement trigger line -->
    <rect x="172" y="420" width="936" height="14" fill="#f1efe6"/>
    <line x1="172" y1="427" x2="1108" y2="427" stroke="#ef4444" stroke-width="4" stroke-dasharray="18 10"/>
    <rect x="184" y="442" width="174" height="26" rx="4" fill="#7f1d1d" fill-opacity="0.92"/>
    <text x="271" y="459.5" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="12.5" fill="#fecaca">VẠCH DỪNG · ĐÈN ĐỎ</text>

    <!-- Prominent Traffic Light Pole & Cantilever Gantry on right -->
    <rect x="1086" y="96" width="22" height="346" fill="#475569" stroke="#1e293b" stroke-width="2"/>
    <rect x="786" y="102" width="310" height="16" rx="4" fill="#64748b" stroke="#1e293b" stroke-width="2"/>
    <!-- Vertical traffic light housing on right post (big & unmistakable) -->
    <rect x="1014" y="130" width="76" height="186" rx="12" fill="#111827" stroke="#475569" stroke-width="3"/>
    <!-- Red glow halo -->
    <circle cx="1052" cy="168" r="38" fill="url(#redGlow)"/>
    <circle cx="1052" cy="168" r="22" fill="#ef4444" stroke="#fecaca" stroke-width="3"/>
    <circle cx="1052" cy="224" r="20" fill="#422006" stroke="#334155" stroke-width="2"/>
    <circle cx="1052" cy="278" r="20" fill="#052e16" stroke="#334155" stroke-width="2"/>
    <!-- Overhead cantilever horizontal red light + digital countdown -->
    <rect x="802" y="88" width="132" height="48" rx="8" fill="#111827" stroke="#475569" stroke-width="2.5"/>
    <circle cx="830" cy="112" r="22" fill="url(#redGlow)"/>
    <circle cx="830" cy="112" r="14" fill="#ef4444" stroke="#fecaca" stroke-width="2"/>
    <circle cx="868" cy="112" r="13" fill="#422006"/>
    <circle cx="906" cy="112" r="13" fill="#052e16"/>
    <rect x="944" y="88" width="54" height="48" rx="6" fill="#090d12" stroke="#ef4444" stroke-width="2"/>
    <text x="971" y="121" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="26" fill="#ef4444">${countdown}</text>

    <!-- Red violation trajectory arrow crossing stop line and pointing into intersection -->
    <line x1="${centerX}" y1="560" x2="${centerX}" y2="${by + bh + 6}" stroke="#ef4444" stroke-width="9" stroke-dasharray="16 10"/>
    <line x1="${centerX}" y1="${by - 34}" x2="${centerX}" y2="${by - 62}" stroke="#ef4444" stroke-width="9"/>
    <polygon points="${centerX},${by - 88} ${centerX - 22},${by - 56} ${centerX + 22},${by - 56}" fill="#ef4444"/>

    <!-- Vehicle crossing past the stop line on zebra crossing -->
    <g transform="translate(${offsetX},${offsetY})">${vehicle.svg}</g>

    <!-- Red violation highlight box + badge -->
    <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="6" fill="none" stroke="#ef4444" stroke-width="3.5"/>
    <rect x="${bx}" y="${by - 32}" width="246" height="28" rx="4" fill="#dc2626"/>
    <text x="${bx + 123}" y="${by - 13}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="13.5" fill="#ffffff">VƯỢT ĐÈN ĐỎ · QUA VẠCH DỪNG</text>
    <!-- Green ANPR plate reticle -->
    <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-dasharray="7 4"/>
  `;
}

function buildSpeedingScene(style: VehicleStyle, plateText: string, telemetry: Telemetry, index: number): string {
  const isTwoWheel = style.kind === "MOTORCYCLE" || style.kind === "EBIKE";
  const vehicle = drawVehicleRear(style, plateText, true);
  const offsetX = isTwoWheel ? 560 + (index % 3) * 26 : 500 + (index % 3) * 24;
  const offsetY = isTwoWheel ? 286 : 284;
  const limit = telemetry.speedLimit ?? 60;
  const measured = telemetry.speedMeasured ?? 68;

  const rx = offsetX + vehicle.plateRect.x - 6;
  const ry = offsetY + vehicle.plateRect.y - 6;
  const rw = vehicle.plateRect.w + 12;
  const rh = vehicle.plateRect.h + 12;

  const bx = offsetX + vehicle.bodyRect.x - 14;
  const by = offsetY + vehicle.bodyRect.y - 14;
  const bw = vehicle.bodyRect.w + 28;
  const bh = vehicle.bodyRect.h + 28;
  const cx = bx + bw / 2;
  const cy = by + bh / 2;

  return `
    <!-- Bright highway sky + distant bridge pylons -->
    <rect width="1280" height="175" fill="url(#skyBright)"/>
    <path d="M510 175 L540 78 L552 78 L565 175 Z M725 175 L740 78 L752 78 L780 175 Z" fill="#94a3b8" fill-opacity="0.55"/>
    <line x1="546" y1="88" x2="420" y2="175" stroke="#cbd5e1" stroke-width="2"/>
    <line x1="546" y1="104" x2="460" y2="175" stroke="#cbd5e1" stroke-width="1.5"/>
    <line x1="746" y1="88" x2="870" y2="175" stroke="#cbd5e1" stroke-width="2"/>
    <line x1="746" y1="104" x2="830" y2="175" stroke="#cbd5e1" stroke-width="1.5"/>
    <!-- Roadside embankments -->
    <rect y="175" width="1280" height="545" fill="#5e6b58"/>
    <!-- Wide multi-lane boulevard / overpass asphalt -->
    <path d="M295 175 H985 L1270 720 H10 Z" fill="url(#asphalt)"/>
    <!-- Steel guardrails along shoulders -->
    <path d="M286 175 L0 692 M994 175 L1280 692" stroke="#cbd5e1" stroke-width="10"/>
    <path d="M312 175 L34 720 M968 175 L1246 720" stroke="#f1efe6" stroke-width="5"/>
    <!-- Central median concrete barrier -->
    <path d="M495 175 L286 720 L316 720 L512 175 Z" fill="#94a3b8"/>
    <path d="M504 175 L301 720" stroke="#facc15" stroke-width="3" stroke-dasharray="18 22"/>
    <!-- Fast lane dashed dividers -->
    <path d="M745 175 L920 720" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="34 26"/>
    <!-- Streetlight poles -->
    <path d="M235 190 V92 L292 84 M1045 190 V92 L988 84" fill="none" stroke="#475569" stroke-width="6"/>

    <!-- Radar measurement zone on road surface -->
    <polygon points="435,342 870,342 935,526 370,526" fill="#0ea5e9" fill-opacity="0.16" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="14 8"/>
    <line x1="422" y1="366" x2="882" y2="366" stroke="#38bdf8" stroke-width="3.5"/>
    <line x1="382" y1="504" x2="922" y2="504" stroke="#ef4444" stroke-width="3.5"/>
    <rect x="386" y="510" width="218" height="24" rx="4" fill="#0c4a6e" fill-opacity="0.9"/>
    <text x="495" y="526" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="12" fill="#bae6fd">VÙNG ĐO TỐC ĐỘ RADAR</text>

    <!-- Radar sweep beam from upper-right sensor -->
    <polygon points="1030,118 ${bx + bw},${by + 16} ${bx + 20},${by + bh - 16}" fill="#ef4444" fill-opacity="0.09"/>
    <line x1="1030" y1="118" x2="${cx}" y2="${cy}" stroke="#ef4444" stroke-width="2" stroke-dasharray="8 6"/>

    <!-- Speed limit sign P.127 on right roadside (exact limit from fixture!) -->
    <rect x="1086" y="294" width="14" height="190" fill="#64748b" stroke="#1e293b" stroke-width="1.5"/>
    <circle cx="1093" cy="240" r="58" fill="#ffffff" stroke="#dc2626" stroke-width="13"/>
    <text x="1093" y="257" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="48" fill="#111827">${limit}</text>
    <rect x="1028" y="310" width="130" height="30" rx="4" fill="#f8fafc" stroke="#1e293b" stroke-width="2"/>
    <text x="1093" y="329.5" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="13" fill="#111827">TỐI ĐA ${limit} KM/H</text>

    <!-- Motion speed lines trailing behind vehicle -->
    <line x1="${bx + 22}" y1="${by + bh + 18}" x2="${bx + 6}" y2="${by + bh + 72}" stroke="#f8fafc" stroke-opacity="0.55" stroke-width="3.5"/>
    <line x1="${bx + bw / 2}" y1="${by + bh + 14}" x2="${bx + bw / 2}" y2="${by + bh + 78}" stroke="#f8fafc" stroke-opacity="0.5" stroke-width="3.5"/>
    <line x1="${bx + bw - 22}" y1="${by + bh + 18}" x2="${bx + bw - 6}" y2="${by + bh + 72}" stroke="#f8fafc" stroke-opacity="0.55" stroke-width="3.5"/>

    <!-- Target vehicle -->
    <g transform="translate(${offsetX},${offsetY})">${vehicle.svg}</g>

    <!-- Target lock corners around vehicle -->
    <path d="M${bx} ${by + 28} V${by} H${bx + 28} M${bx + bw - 28} ${by} H${bx + bw} V${by + 28} M${bx} ${by + bh - 28} V${by + bh} H${bx + 28} M${bx + bw - 28} ${by + bh} H${bx + bw} V${by + bh - 28}" fill="none" stroke="#ef4444" stroke-width="4.5"/>
    <!-- Floating speed lock callout matching 100% of telemetry -->
    <rect x="${cx - 134}" y="${by - 50}" width="268" height="40" rx="6" fill="#991b1b" stroke="#fca5a5" stroke-width="2"/>
    <text x="${cx}" y="${by - 23}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="20" fill="#ffffff">RADAR ${measured} / ${limit} km/h</text>
    <!-- Green ANPR plate reticle -->
    <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-dasharray="7 4"/>
  `;
}

function buildWrongLaneScene(style: VehicleStyle, plateText: string): string {
  const vehicle = drawVehicleRear(style, plateText, true);
  // Car angled straddling the solid white divider between car lane and motorcycle lane
  const offsetX = 695;
  const offsetY = 278;

  return `
    ${drawUrbanHorizon("sky")}
    <rect y="175" width="1280" height="545" fill="#6f786d"/>
    <!-- Wide multi-lane urban street -->
    <path d="M180 175 H1100 L1270 720 H10 Z" fill="url(#asphalt)"/>

    <!-- Overhead lane assignment gantry (R.412) -->
    <rect x="132" y="88" width="16" height="295" fill="#475569"/>
    <rect x="1132" y="88" width="16" height="295" fill="#475569"/>
    <rect x="132" y="92" width="1016" height="12" fill="#64748b"/>
    <rect x="330" y="76" width="166" height="56" rx="6" fill="#1d4ed8" stroke="#ffffff" stroke-width="2.5"/>
    <text x="413" y="100" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="14" fill="#ffffff">LÀN Ô TÔ</text>
    <text x="413" y="121" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="16" fill="#93c5fd">↑ ĐI THẲNG</text>
    <rect x="780" y="76" width="196" height="56" rx="6" fill="#1d4ed8" stroke="#ffffff" stroke-width="2.5"/>
    <text x="878" y="100" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="14" fill="#ffffff">LÀN XE MÁY</text>
    <text x="878" y="121" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="14" fill="#fde047">CẤM Ô TÔ LẤN LÀN</text>

    <!-- Double solid yellow center line (left) -->
    <path d="M275 175 L125 720" stroke="#facc15" stroke-width="6"/>
    <path d="M291 175 L145 720" stroke="#facc15" stroke-width="6"/>
    <!-- Dashed car-lane divider -->
    <path d="M510 175 L465 720" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="32 24"/>
    <!-- BOLD SOLID WHITE LINE separating car lane and motorcycle lane -->
    <path d="M742 175 L828 720" stroke="#ffffff" stroke-width="9"/>
    <!-- Glowing red/amber violation strip right along the crossed solid white line -->
    <path d="M766 325 L805 570" stroke="#ef4444" stroke-width="18" stroke-opacity="0.5"/>
    <path d="M766 325 L805 570" stroke="#fbbf24" stroke-width="6" stroke-dasharray="14 8"/>
    <!-- Right curb edge -->
    <path d="M1070 175 L1230 720" stroke="#e2e8f0" stroke-width="5"/>

    <!-- Painted lane arrows on asphalt -->
    <g fill="#f1f5f9" fill-opacity="0.82">
      <!-- Car lane straight arrow -->
      <polygon points="365,390 398,448 377,448 377,522 353,522 353,448 332,448"/>
      <!-- Center lane straight arrow -->
      <polygon points="620,390 652,448 632,448 632,522 608,522 608,448 588,448"/>
      <!-- Right lane motorcycle arrow + label -->
      <polygon points="1015,382 1047,440 1027,440 1027,502 1003,502 1003,440 983,440"/>
    </g>
    <text x="1015" y="528" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="15.5" fill="#fde047" fill-opacity="0.92">LÀN XE MÁY</text>

    <!-- Curved amber/red arrow illustrating illegal encroachment across solid white line -->
    <path d="M625 548 Q690 488 776 445" fill="none" stroke="#f59e0b" stroke-width="7" stroke-dasharray="12 7"/>
    <polygon points="798,434 766,434 778,460" fill="#f59e0b"/>

    <!-- Car angled across the solid white line (with aligned ANPR plate reticle) -->
    <g transform="translate(${offsetX},${offsetY}) rotate(8, 120, 120)">
      ${vehicle.svg}
      <rect x="${vehicle.plateRect.x - 6}" y="${vehicle.plateRect.y - 6}" width="${vehicle.plateRect.w + 12}" height="${vehicle.plateRect.h + 12}" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-dasharray="7 4"/>
    </g>

    <!-- Highlight frame on encroaching car & crossed line zone -->
    <rect x="684" y="268" width="268" height="236" rx="8" fill="none" stroke="#f59e0b" stroke-width="4"/>
    <rect x="684" y="232" width="268" height="30" rx="4" fill="#b45309"/>
    <text x="818" y="252" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="13.5" fill="#ffffff">ĐÈ VẠCH LIỀN · LẤN LÀN XE MÁY</text>
  `;
}

function buildIllegalParkingScene(style: VehicleStyle, plateText: string): string {
  const vehicle = drawVehicleRear(style, plateText, true);
  // Car parked tight along the right urban curb beside P.130 sign
  const offsetX = 635;
  const offsetY = 278;

  const rx = offsetX + vehicle.plateRect.x - 6;
  const ry = offsetY + vehicle.plateRect.y - 6;
  const rw = vehicle.plateRect.w + 12;
  const rh = vehicle.plateRect.h + 12;

  const bx = offsetX + vehicle.bodyRect.x - 10;
  const by = offsetY + vehicle.bodyRect.y - 10;
  const bw = vehicle.bodyRect.w + 20;
  const bh = vehicle.bodyRect.h + 20;

  return `
    ${drawUrbanHorizon("sky")}
    <!-- Asphalt roadway on left/center -->
    <rect y="175" width="1280" height="545" fill="url(#asphalt)"/>
    <!-- Urban sidewalk on the right with paving stone grid -->
    <polygon points="885,175 1280,175 1280,720 1020,720" fill="#cbd5e1"/>
    <path d="M905 240 H1280 M928 310 H1280 M952 385 H1280 M978 465 H1280 M1005 550 H1280 M1050 175 L1185 720 M1165 175 L1280 570" stroke="#94a3b8" stroke-width="1.8"/>
    <!-- Black & Yellow painted curbstone along sidewalk edge -->
    <path d="M885 175 L1020 720" stroke="#1e293b" stroke-width="16"/>
    <path d="M885 175 L1020 720" stroke="#facc15" stroke-width="12" stroke-dasharray="28 28"/>
    <!-- Roadway lane lines to the left -->
    <path d="M295 175 L110 720" stroke="#e5c86b" stroke-width="5"/>
    <path d="M565 175 L515 720" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="32 24"/>

    <!-- Hatched no-parking zone on asphalt directly beside curb -->
    <polygon points="620,250 895,250 960,520 590,520" fill="#ef4444" fill-opacity="0.16" stroke="#ef4444" stroke-width="3" stroke-dasharray="14 8"/>
    <line x1="630" y1="295" x2="705" y2="250" stroke="#fca5a5" stroke-opacity="0.45" stroke-width="3"/>
    <line x1="616" y1="355" x2="780" y2="250" stroke="#fca5a5" stroke-opacity="0.45" stroke-width="3"/>
    <line x1="604" y1="420" x2="860" y2="250" stroke="#fca5a5" stroke-opacity="0.45" stroke-width="3"/>
    <line x1="595" y1="485" x2="915" y2="285" stroke="#fca5a5" stroke-opacity="0.45" stroke-width="3"/>
    <line x1="645" y1="520" x2="935" y2="345" stroke="#fca5a5" stroke-opacity="0.45" stroke-width="3"/>

    <!-- Huge P.130 No Stopping & No Parking Sign on sidewalk -->
    <rect x="1064" y="294" width="16" height="218" fill="#e2e8f0" stroke="#1e293b" stroke-width="1.5"/>
    <rect x="1064" y="324" width="16" height="28" fill="#dc2626"/>
    <rect x="1064" y="382" width="16" height="28" fill="#dc2626"/>
    <rect x="1064" y="440" width="16" height="28" fill="#dc2626"/>
    <!-- P.130 sign circle: blue fill, thick red border, red X -->
    <circle cx="1072" cy="232" r="62" fill="#1d4ed8" stroke="#dc2626" stroke-width="14"/>
    <line x1="1032" y1="192" x2="1112" y2="272" stroke="#dc2626" stroke-width="13"/>
    <line x1="1112" y1="192" x2="1032" y2="272" stroke="#dc2626" stroke-width="13"/>
    <!-- Auxiliary white plate under P.130 -->
    <rect x="992" y="308" width="160" height="34" rx="4" fill="#ffffff" stroke="#1e293b" stroke-width="2"/>
    <text x="1072" y="329.5" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="13" fill="#dc2626">CẤM DỪNG &amp; ĐỖ XE</text>

    <!-- Leader arrow from P.130 sign to illegally parked vehicle -->
    <line x1="1008" y1="248" x2="${bx + bw + 6}" y2="${by + 58}" stroke="#fbbf24" stroke-width="3.5" stroke-dasharray="10 6"/>
    <circle cx="${bx + bw + 6}" cy="${by + 58}" r="6" fill="#fbbf24"/>

    <!-- Parked car along the curb -->
    <g transform="translate(${offsetX},${offsetY})">${vehicle.svg}</g>

    <!-- Violation frame & badge -->
    <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="6" fill="none" stroke="#f59e0b" stroke-width="4"/>
    <rect x="${bx}" y="${by - 34}" width="246" height="30" rx="4" fill="#b45309"/>
    <text x="${bx + 123}" y="${by - 14}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="13.5" fill="#ffffff">ĐỖ XE NƠI CẤM (BIỂN P.130)</text>
    <!-- Green ANPR plate reticle -->
    <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-dasharray="7 4"/>
  `;
}

function buildNoSeatbeltScene(style: VehicleStyle, plateText: string): string {
  const vehicle = drawCarFrontNoSeatbelt(style, plateText);
  const offsetX = 330;
  const offsetY = 236;

  const rx = offsetX + vehicle.plateRect.x - 6;
  const ry = offsetY + vehicle.plateRect.y - 6;
  const rw = vehicle.plateRect.w + 12;
  const rh = vehicle.plateRect.h + 12;

  const cabinX = offsetX + (vehicle.cabinAnchor?.x ?? 210);
  const cabinY = offsetY + (vehicle.cabinAnchor?.y ?? 95);

  return `
    ${drawUrbanHorizon("sky")}
    <rect y="175" width="1280" height="545" fill="#5e695c"/>
    <!-- Front-facing overhead enforcement lane -->
    <path d="M210 175 H1070 L1255 720 H25 Z" fill="url(#asphalt)"/>
    <path d="M240 175 L70 720 M1040 175 L1210 720" stroke="#e2e8f0" stroke-width="5"/>
    <path d="M640 175 L640 720" stroke="#e5c86b" stroke-width="4" stroke-dasharray="32 24"/>
    <!-- Overhead gantry bar top frame hint -->
    <rect x="0" y="64" width="1280" height="10" fill="#334155" fill-opacity="0.65"/>

    <!-- Approaching car (front view with transparent windshield) -->
    <g transform="translate(${offsetX},${offsetY})">${vehicle.svg}</g>

    <!-- Leader line from windshield driver zone to Cabin Zoom inset -->
    <line x1="${cabinX}" y1="${cabinY}" x2="824" y2="255" stroke="#fbbf24" stroke-width="3.5" stroke-dasharray="10 6"/>
    <circle cx="${cabinX}" cy="${cabinY}" r="6" fill="#fbbf24"/>

    <!-- Magnified Cabin Inspection Inset (right side) -->
    <g transform="translate(824,116)">
      <rect width="416" height="292" rx="10" fill="#0f172a" fill-opacity="0.93" stroke="#f59e0b" stroke-width="3"/>
      <rect width="416" height="36" rx="10" fill="#b45309"/>
      <text x="16" y="23.5" font-family="Arial, sans-serif" font-weight="700" font-size="14" fill="#ffffff">PHÓNG ĐẠI KHOANG LÁI · KIỂM TRA DÂY AN TOÀN</text>
      <!-- Windshield frame inside zoom inset -->
      <rect x="20" y="50" width="376" height="190" rx="8" fill="#cfe2ee" stroke="#475569" stroke-width="2.5"/>
      <!-- Car interior roof & seat -->
      <rect x="20" y="50" width="376" height="20" fill="#1e293b"/>
      <rect x="132" y="84" width="152" height="156" rx="18" fill="#334155"/>
      <!-- Driver head, hair & light shirt (clearly NO seatbelt across torso) -->
      <circle cx="208" cy="116" r="27" fill="#d9ad8b" stroke="#7c5a43" stroke-width="2"/>
      <path d="M181 114 C181 82 235 82 235 114 C228 98 188 98 181 114 Z" fill="#18181b"/>
      <path d="M142 238 C146 146 270 146 274 238 Z" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/>
      <!-- Steering wheel in foreground -->
      <ellipse cx="208" cy="224" rx="52" ry="15" fill="none" stroke="#0f172a" stroke-width="6.5"/>
      <line x1="208" y1="224" x2="208" y2="238" stroke="#0f172a" stroke-width="6.5"/>
      <!-- Red dashed missing-belt indicator across bare white shirt chest -->
      <line x1="252" y1="156" x2="164" y2="226" stroke="#ef4444" stroke-width="6" stroke-dasharray="11 7"/>
      <circle cx="336" cy="112" r="28" fill="#dc2626" stroke="#fecaca" stroke-width="3"/>
      <line x1="322" y1="98" x2="350" y2="126" stroke="#ffffff" stroke-width="6"/>
      <line x1="350" y1="98" x2="322" y2="126" stroke="#ffffff" stroke-width="6"/>
      <text x="208" y="272" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="15.5" fill="#fde047">KHÔNG PHÁT HIỆN DÂY ĐAI AN TOÀN</text>
    </g>

    <!-- Green ANPR plate reticle on front plate -->
    <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-dasharray="7 4"/>
  `;
}

function buildNoHelmetScene(style: VehicleStyle, plateText: string, index: number): string {
  const vehicle = drawVehicleRear(style, plateText, false);
  const isEbike = style.kind === "EBIKE";
  const offsetX = 430 + (index % 3) * 28;
  const offsetY = 278;

  const rx = offsetX + vehicle.plateRect.x - 6;
  const ry = offsetY + vehicle.plateRect.y - 6;
  const rw = vehicle.plateRect.w + 12;
  const rh = vehicle.plateRect.h + 12;

  const headX = offsetX + (vehicle.headAnchor?.x ?? 72);
  const headY = offsetY + (vehicle.headAnchor?.y ?? 54);

  return `
    ${drawUrbanHorizon("sky")}
    <rect y="175" width="1280" height="545" fill="#636d5d"/>
    <!-- Urban Hanoi avenue with dedicated two-wheeler lane -->
    <path d="M180 175 H1100 L1265 720 H15 Z" fill="url(#asphalt)"/>
    <path d="M210 175 L56 720 M1070 175 L1224 720" stroke="#e2e8f0" stroke-width="5"/>
    <path d="M640 175 L640 720" stroke="#e5c86b" stroke-width="4" stroke-dasharray="32 24"/>
    <path d="M870 175 L965 720" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="28 24"/>

    <!-- Motorbike or E-bike with bareheaded rider -->
    <g transform="translate(${offsetX},${offsetY})">${vehicle.svg}</g>

    <!-- Highlight circle directly around bareheaded rider's head -->
    <circle cx="${headX}" cy="${headY}" r="36" fill="none" stroke="#ef4444" stroke-width="4" stroke-dasharray="8 5"/>
    <line x1="${headX + 34}" y1="${headY - 8}" x2="824" y2="236" stroke="#ef4444" stroke-width="3.5" stroke-dasharray="10 6"/>

    <!-- Magnified Head/Helmet Verification Inset -->
    <g transform="translate(824,116)">
      <rect width="416" height="292" rx="10" fill="#0f172a" fill-opacity="0.93" stroke="#ef4444" stroke-width="3"/>
      <rect width="416" height="36" rx="10" fill="#b91c1c"/>
      <text x="16" y="23.5" font-family="Arial, sans-serif" font-weight="700" font-size="14" fill="#ffffff">PHÓNG ĐẠI NGƯỜI LÁI · ${isEbike ? "XE MÁY ĐIỆN" : "XE MÔ TÔ"}</text>
      <rect x="20" y="50" width="376" height="190" rx="8" fill="#475569" stroke="#94a3b8" stroke-width="2"/>
      <!-- Magnified bareheaded rider from rear (dark hair covering back of head, ears, neck - unmistakably NO helmet) -->
      <path d="M108 238 C114 176 246 176 252 238 Z" fill="${isEbike ? "#334155" : "#1e3a5f"}" stroke="#0f172a" stroke-width="2.5"/>
      <rect x="162" y="156" width="36" height="34" rx="10" fill="#d9ad8b"/>
      <circle cx="135" cy="128" r="9" fill="#d9ad8b" stroke="#7c5a43" stroke-width="1.5"/>
      <circle cx="225" cy="128" r="9" fill="#d9ad8b" stroke="#7c5a43" stroke-width="1.5"/>
      <circle cx="180" cy="124" r="44" fill="#18181b" stroke="#09090b" stroke-width="2"/>
      <path d="M146 144 Q180 172 214 144 L208 162 Q180 174 152 162 Z" fill="#d9ad8b"/>
      <path d="M148 106 C162 84 198 84 212 106" fill="none" stroke="#3f3f46" stroke-width="4"/>
      <path d="M156 122 C168 104 192 104 204 122" fill="none" stroke="#27272a" stroke-width="3.5"/>
      <!-- Red target ring around bare head -->
      <circle cx="180" cy="120" r="56" fill="none" stroke="#ef4444" stroke-width="4" stroke-dasharray="10 6"/>
      <!-- Prohibited no-helmet icon on right side of inset -->
      <circle cx="328" cy="138" r="40" fill="#1e293b" stroke="#ef4444" stroke-width="5"/>
      <path d="M304 142 C304 114 352 114 352 142 L348 152 H308 Z" fill="#94a3b8"/>
      <line x1="298" y1="108" x2="358" y2="168" stroke="#ef4444" stroke-width="7"/>
      <text x="208" y="272" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="16" fill="#fde047">KHÔNG ĐỘI MŨ BẢO HIỂM</text>
    </g>

    <!-- Green ANPR plate reticle -->
    <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-dasharray="7 4"/>
  `;
}

function buildWrongWayScene(style: VehicleStyle, plateText: string, index: number): string {
  const vehicle = drawTwoWheelerFront(style, plateText);
  const offsetX = 560 + (index % 3) * 28;
  const offsetY = 270;

  const rx = offsetX + vehicle.plateRect.x - 6;
  const ry = offsetY + vehicle.plateRect.y - 6;
  const rw = vehicle.plateRect.w + 12;
  const rh = vehicle.plateRect.h + 12;

  const bx = offsetX + vehicle.bodyRect.x - 12;
  const by = offsetY + vehicle.bodyRect.y - 12;
  const bw = vehicle.bodyRect.w + 24;
  const bh = vehicle.bodyRect.h + 24;
  const cx = bx + bw / 2;

  return `
    ${drawUrbanHorizon("sky")}
    <rect y="175" width="1280" height="545" fill="#687266"/>
    <!-- One-way urban street -->
    <path d="M210 175 H1070 L1255 720 H25 Z" fill="url(#asphalt)"/>
    <path d="M240 175 L64 720 M1040 175 L1216 720" stroke="#e2e8f0" stroke-width="5"/>
    <path d="M640 175 L640 720" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="32 24"/>

    <!-- Large painted ONE-WAY forward arrows (pointing UP/away from camera) -->
    <g fill="#f1f5f9" fill-opacity="0.82">
      <polygon points="395,295 438,365 412,365 412,472 378,472 378,365 352,365"/>
      <polygon points="845,295 888,365 862,365 862,472 828,472 828,365 802,365"/>
    </g>
    <rect x="292" y="484" width="206" height="28" rx="4" fill="#1e3a8a" fill-opacity="0.88"/>
    <text x="395" y="502.5" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="13" fill="#dbeafe">↑ CHIỀU ĐƯỜNG MỘT CHIỀU</text>

    <!-- Prominent P.102 "No Entry / Wrong Way" Sign on right roadside -->
    <rect x="1084" y="294" width="16" height="214" fill="#64748b" stroke="#1e293b" stroke-width="1.5"/>
    <circle cx="1092" cy="234" r="62" fill="#dc2626" stroke="#ffffff" stroke-width="5"/>
    <rect x="1044" y="220" width="96" height="28" rx="3" fill="#ffffff"/>
    <rect x="1008" y="310" width="168" height="34" rx="4" fill="#ffffff" stroke="#1e293b" stroke-width="2"/>
    <text x="1092" y="331.5" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="13" fill="#dc2626">CẤM ĐI NGƯỢC CHIỀU</text>

    <!-- Large RED wrong-way arrow pointing DOWN (toward camera, opposing road arrows!) -->
    <line x1="${cx}" y1="196" x2="${cx}" y2="${by - 8}" stroke="#ef4444" stroke-width="8" stroke-dasharray="14 8"/>
    <polygon points="${cx},${by + bh + 52} ${cx - 24},${by + bh + 16} ${cx + 24},${by + bh + 16}" fill="#ef4444"/>
    <line x1="${cx}" y1="${by + bh + 2}" x2="${cx}" y2="${by + bh + 22}" stroke="#ef4444" stroke-width="10"/>

    <!-- Front-facing motorbike / e-bike riding straight against traffic -->
    <g transform="translate(${offsetX},${offsetY})">${vehicle.svg}</g>

    <!-- Red violation box & badge -->
    <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="6" fill="none" stroke="#ef4444" stroke-width="4"/>
    <rect x="${cx - 126}" y="${by - 36}" width="252" height="30" rx="4" fill="#dc2626"/>
    <text x="${cx}" y="${by - 16}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="13.5" fill="#ffffff">↓ ĐI NGƯỢC CHIỀU (BIỂN P.102)</text>
    <!-- Green ANPR plate reticle -->
    <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-dasharray="7 4"/>
  `;
}

export async function fixtureEvidence(fixture: Fixture, index: number) {
  const style = resolveVehicleStyle(fixture, index);
  const telemetry = hudTelemetry(fixture, index);
  const timestampVn = formatVietnamDateTimeSeconds(fixture.occurredAt);
  const locationText = escapeXml(fixture.location);
  const cameraLabel = escapeXml(hudCameraLabels[fixture.cameraCode] ?? fixture.cameraCode);
  const plateText = escapeXml(fixture.plate);

  let sceneBody: string;
  switch (telemetry.scene) {
    case "RED_LIGHT":
      sceneBody = buildRedLightScene(style, plateText, index);
      break;
    case "SPEEDING":
      sceneBody = buildSpeedingScene(style, plateText, telemetry, index);
      break;
    case "WRONG_LANE":
      sceneBody = buildWrongLaneScene(style, plateText);
      break;
    case "ILLEGAL_PARKING":
      sceneBody = buildIllegalParkingScene(style, plateText);
      break;
    case "NO_SEATBELT":
      sceneBody = buildNoSeatbeltScene(style, plateText);
      break;
    case "NO_HELMET":
      sceneBody = buildNoHelmetScene(style, plateText, index);
      break;
    case "WRONG_WAY":
      sceneBody = buildWrongWayScene(style, plateText, index);
      break;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${EVIDENCE_WIDTH}" height="${EVIDENCE_HEIGHT}" viewBox="0 0 ${EVIDENCE_WIDTH} ${EVIDENCE_HEIGHT}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#7c92a4"/>
        <stop offset="100%" stop-color="#c0ced8"/>
      </linearGradient>
      <linearGradient id="skyBright" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#698cb0"/>
        <stop offset="100%" stop-color="#bfd3e4"/>
      </linearGradient>
      <linearGradient id="asphalt" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#565d62"/>
        <stop offset="100%" stop-color="#373d41"/>
      </linearGradient>
      <radialGradient id="redGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ff3b30" stop-opacity="0.95"/>
        <stop offset="55%" stop-color="#ef4444" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#ef4444" stop-opacity="0"/>
      </radialGradient>
    </defs>

    ${sceneBody}

    <!-- Bottom-left ANPR license plate zoom card -->
    <g transform="translate(24,548)">
      <rect width="268" height="106" rx="6" fill="#0b1217" fill-opacity="0.9" stroke="#3c4d59" stroke-width="1.5"/>
      <text x="14" y="23" font-family="Arial, sans-serif" font-size="12" font-weight="700" fill="#94b8cf">VÙNG BIỂN SỐ</text>
      <text x="254" y="23" text-anchor="end" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="${style.yellowPlate ? "#facc15" : "#cbd5e1"}">${escapeXml(style.badge)}</text>
      <rect x="14" y="34" width="240" height="56" rx="5" fill="${style.plateBg}" stroke="${style.plateBorder}" stroke-width="2.5"/>
      <text x="134" y="71" text-anchor="middle" font-family="Arial, sans-serif" font-size="27" font-weight="700" fill="#111827">${plateText}</text>
    </g>

    <!-- Bottom-right Violation Telemetry HUD card -->
    <g transform="translate(868,548)">
      <rect width="388" height="106" rx="6" fill="#0b1217" fill-opacity="0.9" stroke="#3c4d59" stroke-width="1.5"/>
      <rect x="0" y="0" width="6" height="106" rx="3" fill="${telemetry.accent}"/>
      <text x="20" y="26" font-family="Arial, sans-serif" font-size="13" font-weight="700" fill="${telemetry.accent}">${escapeXml(telemetry.tag)}</text>
      <text x="20" y="61" font-family="Arial, sans-serif" font-size="25" font-weight="700" fill="#f8fafc">${escapeXml(telemetry.headline)}</text>
      <text x="20" y="88" font-family="Arial, sans-serif" font-size="14" fill="#cbd5e1">${escapeXml(telemetry.detail)}</text>
    </g>

    <!-- Top Hanoi Camera HUD bar -->
    <rect width="1280" height="48" fill="#0b1217" fill-opacity="0.9"/>
    <circle cx="22" cy="24" r="6" fill="#ef4444"/>
    <text x="38" y="30" font-family="Arial, sans-serif" font-size="16" font-weight="700" fill="#f8fafc">CAM ${cameraLabel}</text>
    <text x="196" y="30" font-family="Arial, sans-serif" font-size="15" fill="#d8e2ea">${locationText}</text>
    <text x="1256" y="30" text-anchor="end" font-family="Arial, sans-serif" font-size="16.5" font-weight="700" fill="#f8fafc">${timestampVn}</text>

    <!-- Bottom Hanoi CSGT agency HUD bar -->
    <rect y="674" width="1280" height="46" fill="#0b1217" fill-opacity="0.92"/>
    <text x="24" y="703" font-family="Arial, sans-serif" font-size="15.5" font-weight="700" fill="#e2e8f0">PHÒNG CSGT - CÔNG AN TP. HÀ NỘI</text>
    <text x="1256" y="703" text-anchor="end" font-family="Arial, sans-serif" font-size="14" fill="#94a3b8">HỆ THỐNG CAMERA GIÁM SÁT GIAO THÔNG · 1280×720</text>
  </svg>`;
  const bytes = await sharp(Buffer.from(svg)).png().toBuffer();
  return new File([new Uint8Array(bytes)], "anh-giam-sat.png", { type: "image/png" });
}
