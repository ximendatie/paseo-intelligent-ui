// Playground-only adapter. The installed plugin always imports Paseo's HtmlFrame.
export function HtmlFrame({ html, height, testID }: { html: string; height?: number; testID?: string }) {
  const csp =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'";
  return (
    <iframe
      title="受限应用"
      data-testid={testID}
      style={{ width: "100%", border: 0, borderRadius: 14, height: height ?? 360 }}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={
        '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
        csp +
        '"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        html
      }
    />
  );
}
