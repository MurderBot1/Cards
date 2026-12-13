// The phone's flashlight ("torch") for the scanner, for scanning in the dark. A camera track says whether it has one
// (`getCapabilities().torch`, true only for a rear camera with a flash) and takes it on or off as an "advanced"
// constraint. Kept apart from the scanner so it can be tested with a fake track.

export function torchSupported(track) {
  try {
    return !!(track && typeof track.getCapabilities === 'function' && track.getCapabilities().torch);
  } catch (e) {
    return false;
  }
}

// Switches the torch on or off. Resolves to whether it is on afterwards (false if it can't be switched at all).
export async function setTorch(track, on) {
  if (!torchSupported(track)) return false;
  try {
    await track.applyConstraints({ advanced: [{ torch: !!on }] });
    return !!on;
  } catch (e) {
    return false;
  }
}

// The flashlight button is for the phone apps only: a desktop webcam has no torch worth offering a button for, so on
// Windows, macOS and Linux it stays hidden even if a camera claims to have one. `platform` is detectPlatform()'s answer.
export function torchAllowedOn(platform) {
  return platform === 'android' || platform === 'ios';
}
