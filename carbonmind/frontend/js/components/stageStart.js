import { icon } from "./icons.js";

export function renderStageStart() {
  return `
    <div class="start-shell">
      <div class="start-hero">
        <div class="start-backdrop" aria-hidden="true">
          <img src="./assets/hero-scene.jpg"
               width="1920" height="1080" fetchpriority="high" data-fallback="hero"
               alt="Sunlit university engineering workspace with a timber lab desk, two monitors, and a chair beside courtyard windows on the right and open plaster wall on the left" />
        </div>

        <div class="start-copy">
          <p class="panel-eyebrow"><span class="panel-idx mono">01</span><span>Start</span></p>
          <h1 id="heroTitle">Measure a room’s carbon footprint from one photo</h1>
          <p class="lead">Count equipment, separate annual electricity from one-time manufacturing carbon, and build a room reduction plan</p>

          <div class="start-dropzone" id="startDropZone" data-drop-zone>
            <div class="start-ctas">
              <button type="button" class="btn btn-primary btn-lg" data-action="trigger-upload">
                ${icon("upload", 18, 1.5)} Upload room photo
              </button>
              <button type="button" class="btn btn-lg" data-action="open-camera">
                ${icon("camera", 18, 1.5)} Capture photo
              </button>
            </div>
            <p class="start-drop-hint">Drop any JPEG, PNG, or WebP room photo here to scan</p>
            <div class="drop-banner" aria-hidden="true">Drop room photo to scan</div>
          </div>
        </div>
      </div>
    </div>
  `;
}
