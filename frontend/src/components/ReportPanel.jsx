import React from "react";
import SoapRecommendationCard from "./SoapRecommendationCard";
import { getApiEndpoint } from "../config/api";

const SKIN_TYPE_LABELS = {
  oily: "Oily",
  dry: "Dry",
  combination: "Combination",
  normal: "Normal",
};

const MOISTURE_LEVEL_LABELS = {
  low: "Low",
  medium: "Medium",
  good: "Good",
};

function getSkinTypeLabel(report) {
  const raw = report?.skinType ?? report?.skin_type;
  if (typeof raw !== "string") return null;
  return SKIN_TYPE_LABELS[raw.trim().toLowerCase()] || null;
}

function getMoistureInfo(report) {
  const value = report?.moisture;
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const thresholdValue = typeof report?.moistureRaw === "number" && Number.isFinite(report.moistureRaw)
    ? report.moistureRaw
    : clamped;
  const rawLevel = typeof report?.moistureLevel === "string"
    ? report.moistureLevel.trim().toLowerCase()
    : null;
  const levelKey = MOISTURE_LEVEL_LABELS[rawLevel]
    ? rawLevel
    : thresholdValue < 40
      ? "low"
      : thresholdValue <= 70
        ? "medium"
        : "good";
  return {
    value: clamped,
    levelLabel: MOISTURE_LEVEL_LABELS[levelKey],
  };
}

export default function ReportPanel({
  report,
  revealActive,
  isExportingPdf,
  onDownloadPdf,
  reportRef,
}) {
  if (!report) return null;

  const skinTypeLabel = getSkinTypeLabel(report);
  const moistureInfo = getMoistureInfo(report);

  const rawTips = Array.isArray(report.tips)
    ? report.tips
    : Array.isArray(report.care_tips)
      ? report.care_tips
      : [];
  const tips = rawTips
    .map((tip) => (typeof tip === "string" ? tip : tip?.tip || tip?.text || tip?.detail || null))
    .filter((tip) => typeof tip === "string" && tip.trim().length > 0);

  const rawSoaps = Array.isArray(report.products)
    ? report.products
    : Array.isArray(report.recommendedSoaps)
      ? report.recommendedSoaps
      : [];
  const soaps = rawSoaps.filter((item) => item && (item.nameEn || item.soap?.nameEn));

  return (
    <section
      className={`report-panel ${revealActive ? "reveal" : ""}`}
      id="reportPanel"
      ref={reportRef}
      dir="ltr"
    >
      {skinTypeLabel && (
        <div className="report-head">
          <div>
            <div className="eyebrow">Skin Type</div>
            <h2 id="skinTypeHeading">{skinTypeLabel}</h2>
          </div>
        </div>
      )}

      {moistureInfo && (
        <div className="moisture-index">
          <div className="moisture-index-head">
            <span className="moisture-index-label">Moisture Index</span>
            <span className="moisture-index-value">
              {moistureInfo.value} / 100 · {moistureInfo.levelLabel}
            </span>
          </div>
          <div
            className="moisture-bar-track"
            role="progressbar"
            aria-label="Moisture Index"
            aria-valuenow={moistureInfo.value}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="moisture-bar-fill"
              style={{ width: `${moistureInfo.value}%` }}
            />
          </div>
        </div>
      )}

      {tips.length > 0 && (
        <div className="care-tips">
          <h3>Care Tips</h3>
          <ul id="careTipsList">
            {tips.map((tip, index) => (
              <li
                key={index}
                style={{ animationDelay: `${0.2 + index * 0.06}s` }}
              >
                {tip}
              </li>
            ))}
          </ul>
        </div>
      )}

      {soaps.length > 0 && (
        <div className="soap-recommendations">
          <h3>Recommended Soaps</h3>
          <div className="soap-grid">
            {soaps.map((item, index) => (
              <SoapRecommendationCard
                key={item.id || item.soap?.id || index}
                recommendation={item}
                getApiEndpoint={getApiEndpoint}
              />
            ))}
          </div>
        </div>
      )}

      <p className="caveats" id="caveatsText">
        This analysis is an estimate and is not a substitute for advice from a dermatologist.
      </p>

      {onDownloadPdf && (
        <button
          className="pdf-btn"
          id="pdfBtn"
          type="button"
          disabled={isExportingPdf}
          onClick={onDownloadPdf}
        >
          <svg className="pdf-btn-icon" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M4 14.5v1A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{isExportingPdf ? "Preparing PDF…" : "Download as PDF"}</span>
        </button>
      )}
    </section>
  );
}
