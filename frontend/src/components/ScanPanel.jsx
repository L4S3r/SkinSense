import React, { useRef } from "react";

export default function ScanPanel({
  stream,
  capturedImage,
  flashActive,
  isScanning,
  viewfinderStatusVisible,
  isDisplay,
  wsStatusText,
  viewfinderStatus,
  report,
  cameraAllowed,
  selectedFile,
  preflightError,
  preflightWarning,
  isValidatingFile,
  onCapture,
  onFileSelect,
  onClearFile,
  onRetry,
  videoRef,
  canvasRef,
}) {
  const fileInputRef = useRef(null);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file && onFileSelect) {
      onFileSelect(file);
    }
  };

  const analyzeDisabled = selectedFile
    ? isScanning || isValidatingFile || Boolean(preflightError)
    : !cameraAllowed || isScanning || isValidatingFile;

  return (
    <section className="scan-panel" id="scanPanel">
      <div className={`viewfinder ${flashActive ? "flash" : ""}`} id="viewfinder">
        {stream && !capturedImage && (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
          />
        )}
        <canvas ref={canvasRef} style={{ display: "none" }} />
        {capturedImage && (
          <img
            id="frozenFrame"
            className={`frozen-frame ${selectedFile ? "uploaded-preview" : ""}`}
            src={capturedImage}
            alt="Captured photo"
          />
        )}

        <svg className="face-guide" viewBox="0 0 300 300" aria-hidden="true">
          <ellipse cx="150" cy="150" rx="88" ry="112" />
        </svg>

        {isScanning && <div className="scan-line" id="scanLine" />}

        <div className="corner tl"></div>
        <div className="corner tr"></div>
        <div className="corner bl"></div>
        <div className="corner br"></div>

        {viewfinderStatusVisible && !selectedFile && (
          <p className="viewfinder-status" id="viewfinderStatus">
            {isDisplay ? wsStatusText : viewfinderStatus}
          </p>
        )}
      </div>

      {!isDisplay && !report && (
        <>
          {preflightError && (
            <p className="preflight-message preflight-error" id="preflightError" role="alert">
              {preflightError}
            </p>
          )}
          {!preflightError && preflightWarning && (
            <p className="preflight-message preflight-warning" id="preflightWarning">
              {preflightWarning}
            </p>
          )}
        </>
      )}

      {!isDisplay && (
        <div className="controls">
          {!report ? (
            <>
              <button
                className="btn btn-primary"
                id="captureBtn"
                disabled={analyzeDisabled}
                onClick={onCapture}
              >
                {!isScanning && <span className="btn-dot"></span>}
                {isScanning
                  ? "Analyzing…"
                  : isValidatingFile
                    ? "Checking photo…"
                    : selectedFile
                      ? "Analyze photo"
                      : "Capture & analyze"}
              </button>

              <input
                ref={fileInputRef}
                id="photoUploadInput"
                type="file"
                accept="image/jpeg,image/png"
                style={{ display: "none" }}
                onChange={handleFileChange}
              />

              {selectedFile ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  id="clearUploadBtn"
                  disabled={isScanning}
                  onClick={onClearFile}
                >
                  Use camera
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost"
                  id="uploadBtn"
                  disabled={isScanning}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Upload photo
                </button>
              )}
            </>
          ) : (
            <button className="btn btn-ghost" id="retryBtn" onClick={onRetry}>
              Scan again
            </button>
          )}
        </div>
      )}

      {!isDisplay && !isScanning && !report && (
        <div className="photo-checklist" id="hint">
          <span className="photo-checklist-title">Photo checklist:</span>
          <span>Front-facing · No makeup · No glasses · Forehead visible · Even lighting</span>
        </div>
      )}
    </section>
  );
}
