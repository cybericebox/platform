// Tells whether a picture has no transparent pixel at all: a logo with its own background (a white or coloured
// rectangle) is opaque, and an one-colour recolouring would turn it into a solid block. A file the browser cannot
// decode is not told to be opaque. The picture is drawn small; a transparent background stays transparent.

const probeSide = 96;
const opaqueAlpha = 250;

async function decode(file: Blob): Promise<{source: CanvasImageSource; width: number; height: number; release: () => void} | null> {
    if (typeof createImageBitmap === "function" && file.type !== "image/svg+xml") {
        try {
            const bitmap = await createImageBitmap(file);
            return {source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close()};
        } catch {return null;}
    }
    if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return null;
    const url = URL.createObjectURL(file);
    const image = new Image();
    const loaded = await new Promise<boolean>(resolve => {image.onload = () => resolve(true); image.onerror = () => resolve(false); image.src = url;});
    if (!loaded) {URL.revokeObjectURL(url); return null;}
    return {source: image, width: image.naturalWidth || probeSide, height: image.naturalHeight || probeSide, release: () => URL.revokeObjectURL(url)};
}

export async function imageIsOpaque(file: Blob): Promise<boolean> {
    if (file.type === "image/jpeg") return true;
    const picture = await decode(file);
    if (!picture) return false;
    try {
        const scale = Math.min(1, probeSide / Math.max(picture.width, picture.height, 1));
        const width = Math.max(1, Math.round(picture.width * scale)), height = Math.max(1, Math.round(picture.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) return false;
        context.drawImage(picture.source, 0, 0, width, height);
        const {data} = context.getImageData(0, 0, width, height);
        for (let index = 3; index < data.length; index += 4) if (data[index] < opaqueAlpha) return false;
        return true;
    } catch {return false;} finally {picture.release();}
}
