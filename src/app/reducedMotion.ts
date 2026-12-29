/** CAMERA SHAKE while nobody has set it: off where the system asks for less motion, else full. */
export const defaultShake = (): 0 | 2 =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 2;
