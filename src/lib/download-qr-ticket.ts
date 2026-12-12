export function downloadQrTicket(svgId: string, eventTitle: string) {
  const svg = document.getElementById(svgId)
  if (!(svg instanceof SVGSVGElement)) {
    throw new Error("The ticket QR code is not ready to download.")
  }

  const svgData = new XMLSerializer().serializeToString(svg)
  const file = new Blob([svgData], {
    type: "image/svg+xml;charset=utf-8",
  })
  const url = URL.createObjectURL(file)
  const link = document.createElement("a")
  const fileName =
    eventTitle
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "event"
  link.href = url
  link.download = `${fileName}-ticket.svg`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
