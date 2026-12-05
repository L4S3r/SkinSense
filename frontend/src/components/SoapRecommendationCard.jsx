import React from "react";

function formatBenefit(soap, reasoning) {
  if (typeof reasoning === "string" && reasoning.trim()) return reasoning;
  if (Array.isArray(soap.targetsConcerns) && soap.targetsConcerns.length > 0) {
    const labels = soap.targetsConcerns.map((c) => c.replace(/_/g, " "));
    return `Helps target ${labels.join(" and ")}.`;
  }
  return null;
}

export default function SoapRecommendationCard({ recommendation, getApiEndpoint }) {
  if (!recommendation) return null;

  const soap = recommendation.soap || recommendation;
  if (!soap?.nameEn) return null;

  const benefit = formatBenefit(soap, recommendation.reasoning);
  const imageSrc = soap.imageAsset
    ? (getApiEndpoint ? getApiEndpoint(`/soaps/${soap.imageAsset}`) : `/soaps/${soap.imageAsset}`)
    : null;

  return (
    <div className="soap-card" dir="ltr">
      {imageSrc && (
        <div className="soap-card-image-wrapper">
          <img
            src={imageSrc}
            alt={soap.nameEn}
            className="soap-card-image"
            crossOrigin="anonymous"
            onError={(e) => {
              e.target.onerror = null;
              e.target.style.display = "none";
            }}
          />
          {soap.isPhotosensitizing && (
            <span className="soap-badge warning" title="Use PM or pair with SPF">
              PM / SPF Caution
            </span>
          )}
        </div>
      )}

      <div className="soap-card-content">
        <div className="soap-card-header">
          <h4 className="soap-title-en">{soap.nameEn}</h4>
        </div>

        {benefit && <p className="soap-reasoning">{benefit}</p>}

        {Array.isArray(soap.keyActives) && soap.keyActives.length > 0 && (
          <div className="soap-actives">
            <span className="soap-section-label">Key Actives:</span>
            <div className="soap-tags">
              {soap.keyActives.map((active, idx) => (
                <span key={idx} className="soap-tag">
                  {active}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
