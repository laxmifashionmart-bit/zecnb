// Never enable real wallet requests on arbitrary preview hosts or custom aliases.
export const trialOrigin = "https://zecnb.vercel.app";
export function allowTrial(origin: string) {
  return (
    origin === trialOrigin ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin)
  );
}
