import React, { useState, useEffect, useRef, useCallback } from "react";
import "./App.css";
import Header from "./components/Header";
import Footer from "./components/Footer";
import ScanPanel from "./components/ScanPanel";
import ReportPanel from "./components/ReportPanel";
import ErrorPanel from "./components/ErrorPanel";
import PdfExportTemplate from "./components/PdfExportTemplate";
import { getApiEndpoint } from "./config/api";
import { downloadReportAsPDF } from "./utils/pdfExporter";
import { validateImagePreflight } from "./utils/imagePreflight";

function getCameraErrorMessage(err) {
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return "Camera requires HTTPS on mobile browsers. Use Upload photo below or open over HTTPS.";
  }
  const name = err?.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission denied — enable it in browser settings or use Upload photo below.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera found on this device — use Upload photo below.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Camera is in use by another app. Close it and tap Enable camera, or use Upload photo.";
  }
  return "Live camera unavailable in this browser — use Upload photo below to take or pick a selfie.";
}

export default function App() {
  const [stream, setStream] = useState(null);
  const [viewfinderStatus, setViewfinderStatus] = useState("Requesting camera access…");
  const [viewfinderStatusVisible, setViewfinderStatusVisible] = useState(true);
  const [cameraAllowed, setCameraAllowed] = useState(false);
  const [isFrontCamera, setIsFrontCamera] = useState(true);
  const [capturedImage, setCapturedImage] = useState(null);
  const [lastCapturedPhoto, setLastCapturedPhoto] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [morphActive, setMorphActive] = useState(false);
  const [flashActive, setFlashActive] = useState(false);
  const [revealActive, setRevealActive] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [backdropActive, setBackdropActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [preflightError, setPreflightError] = useState(null);
  const [preflightWarning, setPreflightWarning] = useState(null);
  const [isValidatingFile, setIsValidatingFile] = useState(false);

  const streamRef = useRef(null);
  const viewfinderRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const reportRef = useRef(null);
  const pdfTemplateRef = useRef(null);

  const handleDownloadPdf = () => {
    downloadReportAsPDF(report, pdfTemplateRef, setIsExportingPdf);
  };

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setStream(null);
    setCameraAllowed(false);
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setReport(null);
    setError(null);
    setCapturedImage(null);
    setViewfinderStatus("Requesting camera access…");
    setViewfinderStatusVisible(true);
    setCameraAllowed(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setViewfinderStatus(getCameraErrorMessage());
      setViewfinderStatusVisible(true);
      return;
    }

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 1920 } },
        audio: false,
      });
      const videoTrack = mediaStream.getVideoTracks()[0];
      const facingMode = videoTrack?.getSettings?.()?.facingMode;
      setIsFrontCamera(facingMode !== "environment");
      streamRef.current = mediaStream;
      setStream(mediaStream);
      setViewfinderStatusVisible(false);
      setCameraAllowed(true);
    } catch (err) {
      console.error("Camera error:", err);
      setViewfinderStatus(getCameraErrorMessage(err));
      setViewfinderStatusVisible(true);
      setCameraAllowed(false);
    }
  }, [stopCamera]);

  useEffect(() => {
    const skinType = (report?.skinType || report?.skin_type || "unclear").toLowerCase();

    if (report) {
      document.body.dataset.skinType = skinType;
    } else {
      delete document.body.dataset.skinType;
    }

    document.body.classList.remove(
      "bg-oily",
      "bg-dry",
      "bg-combination",
      "bg-sensitive",
      "bg-normal",
      "bg-unclear",
      "is-scanning"
    );

    if (report && skinType !== "unclear") {
      document.body.classList.add(`bg-${skinType}`);
    }

    if (isScanning) {
      document.body.classList.add("is-scanning");
    }

    return () => {
      document.body.removeAttribute("data-skin-type");
      document.body.classList.remove(
        "bg-oily",
        "bg-dry",
        "bg-combination",
        "bg-sensitive",
        "bg-normal",
        "bg-unclear",
        "is-scanning"
      );
    };
  }, [report, isScanning]);

  useEffect(() => {
    if (report) {
      setRevealActive(false);
      const timer = setTimeout(() => {
        setRevealActive(true);
      }, 20);
      return () => clearTimeout(timer);
    }
  }, [report]);

  useEffect(() => {
    if (report && !isScanning) {
      const frame = requestAnimationFrame(() => {
        setBackdropActive(true);
      });
      return () => cancelAnimationFrame(frame);
    }
    setBackdropActive(false);
  }, [report, isScanning]);

  useEffect(() => {
    startCamera();
    return () => {
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  // Release mobile camera hardware when the tab/app goes to background
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && streamRef.current) {
        stopCamera();
        if (!capturedImage && !report && !selectedFile) {
          setViewfinderStatus("Camera paused while in background.");
          setViewfinderStatusVisible(true);
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [stopCamera, capturedImage, report, selectedFile]);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  useEffect(() => {
    if (report && reportRef.current) {
      reportRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [report]);

  const triggerShutterFlash = () => {
    setFlashActive(true);
    setTimeout(() => setFlashActive(false), 450);
  };

  const handleFileSelect = async (file) => {
    stopCamera();
    setError(null);
    setReport(null);
    setSelectedFile(file);
    setPreflightError(null);
    setPreflightWarning(null);
    setIsValidatingFile(true);

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCapturedImage(reader.result);
        setLastCapturedPhoto(reader.result);
      }
    };
    reader.readAsDataURL(file);

    const check = await validateImagePreflight(file);
    setIsValidatingFile(false);
    setPreflightWarning(check.warning);
    if (!check.valid) {
      setPreflightError(check.error);
    }
  };

  const handleClearFile = () => {
    setSelectedFile(null);
    setPreflightError(null);
    setPreflightWarning(null);
    setCapturedImage(null);
    setError(null);
    startCamera();
  };

  const captureAndAnalyze = async () => {
    let uploadBlob = selectedFile;
    const fileName = selectedFile?.name || "capture.jpg";

    if (!uploadBlob) {
      if (!streamRef.current || !videoRef.current || !canvasRef.current) return;

      const video = videoRef.current;
      const canvas = canvasRef.current;

      const vw = video.videoWidth || 720;
      const vh = video.videoHeight || 900;

      const rect = viewfinderRef.current?.getBoundingClientRect() || video.getBoundingClientRect();
      const rawAspect = rect && rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 4 / 5;
      const cardAspect = rawAspect < 1 ? rawAspect : 4 / 5;
      const videoAspect = vw / vh;

      // Crop source frame to match the exact object-fit: cover viewfinder area
      let sx = 0;
      let sy = 0;
      let sw = vw;
      let sh = vh;
      if (videoAspect > cardAspect) {
        sw = vh * cardAspect;
        sx = (vw - sw) / 2;
      } else if (videoAspect < cardAspect) {
        sh = vw / cardAspect;
        sy = (vh - sh) / 2;
      }

      const targetW = Math.max(720, Math.min(960, Math.round(Math.min(sw, sh))));
      const targetH = Math.round(targetW / cardAspect);

      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");

      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, targetW, targetH);

      const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
      setCapturedImage(dataUrl);
      setLastCapturedPhoto(dataUrl);

      uploadBlob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92)
      );
      if (!uploadBlob) {
        setError("Failed to capture image.");
        return;
      }

      const check = await validateImagePreflight(uploadBlob);
      setPreflightWarning(check.warning);
      if (!check.valid) {
        setPreflightError(check.error);
        return;
      }
      setPreflightError(null);
    } else if (preflightError) {
      return;
    }

    triggerShutterFlash();
    stopCamera();
    setIsScanning(true);
    setError(null);

    let success = false;
    try {
      const formData = new FormData();
      formData.append("image", uploadBlob, fileName);

      const res = await fetch(getApiEndpoint("/analyze"), {
        method: "POST",
        body: formData,
      });

      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(payload.error || "The analysis failed. Please try again.");
      }

      success = true;
      setMorphActive(true);
      setTimeout(() => {
        setIsScanning(false);
        setReport(payload);
      }, 200);
      setTimeout(() => {
        setMorphActive(false);
      }, 800);
    } catch (err) {
      console.error("Analyze request failed:", err);
      setError(err.message || "Something went wrong. Please try again.");
      setIsScanning(false);
    } finally {
      if (!success) {
        setIsScanning(false);
      }
    }
  };

  const handleRetry = () => {
    setReport(null);
    setCapturedImage(null);
    setSelectedFile(null);
    setPreflightError(null);
    setPreflightWarning(null);
    setError(null);
    startCamera();
  };

  const skinType = (report?.skinType || report?.skin_type || "unclear").toLowerCase();
  const mappedSkinType = (skinType === "oily" || skinType === "dry" || skinType === "combination")
    ? skinType
    : "normal";
  const backdropClass = `backdrop-${mappedSkinType}`;

  return (
    <>
      <div className={`ui-morph-shimmer ${morphActive ? "active" : ""}`} id="uiMorphShimmer" aria-hidden="true"></div>
      <div className="grid-overlay" aria-hidden="true"></div>

      <div id="skinBackdrop" aria-hidden="true">
        <div className={`backdrop-image ${backdropClass} ${backdropActive ? "backdrop-active" : ""}`} aria-hidden="true"></div>
        <div className="backdrop-overlay" aria-hidden="true"></div>
      </div>

      <div className="bubble-field" aria-hidden="true">
        <span className="bubble b1"></span>
        <span className="bubble b2"></span>
        <span className="bubble b3"></span>
        <span className="bubble b4"></span>
        <span className="bubble b5"></span>
        <span className="bubble b6"></span>
        <span className="bubble b7"></span>
        <span className="bubble b8"></span>
        <span className="bubble b9"></span>
        <span className="bubble b10"></span>
        <span className="bubble b11"></span>
        <span className="bubble b12"></span>
        <span className="bubble b13"></span>
        <span className="soap-wrap sw1"><span className="soap-bar"></span></span>
        <span className="soap-wrap sw2"><span className="soap-bar"></span></span>
      </div>

      <Header />

      <main className="stage">
        {!error && (
          <ScanPanel
            stream={stream}
            capturedImage={capturedImage}
            flashActive={flashActive}
            isScanning={isScanning}
            viewfinderStatusVisible={viewfinderStatusVisible}
            viewfinderStatus={viewfinderStatus}
            report={report}
            cameraAllowed={cameraAllowed}
            isFrontCamera={isFrontCamera}
            selectedFile={selectedFile}
            preflightError={preflightError}
            preflightWarning={preflightWarning}
            isValidatingFile={isValidatingFile}
            onCapture={captureAndAnalyze}
            onFileSelect={handleFileSelect}
            onClearFile={handleClearFile}
            onEnableCamera={startCamera}
            onRetry={handleRetry}
            viewfinderRef={viewfinderRef}
            videoRef={videoRef}
            canvasRef={canvasRef}
          />
        )}

        {report && !error && (
          <ReportPanel
            report={report}
            revealActive={revealActive}
            isExportingPdf={isExportingPdf}
            onDownloadPdf={handleDownloadPdf}
            reportRef={reportRef}
          />
        )}

        <ErrorPanel error={error} onRetry={handleRetry} />
      </main>

      <Footer />

      <PdfExportTemplate
        report={report}
        lastCapturedPhoto={lastCapturedPhoto}
        pdfTemplateRef={pdfTemplateRef}
      />
    </>
  );
}
