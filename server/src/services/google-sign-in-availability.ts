import { isCloudManagedInstance } from "./cloud-instance.js";

export function pilibalaGoogleSignInAvailable(): boolean {
  return isCloudManagedInstance();
}
