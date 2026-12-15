const imageSizes = new Set(['original', 'thumb', 'preview']);

export async function sendImageVariant(res, filename, requestedSize, readImage) {
    const size = imageSizes.has(requestedSize) ? requestedSize : 'preview';
    const image = await readImage(filename, size);
    if (!image) return res.sendStatus(404);

    const extension = size === 'original' ? filename.split('.').pop() : 'webp';
    return res
        .type(extension === 'jpg' ? 'jpeg' : extension)
        .set({
            'Cache-Control': 'private, max-age=300',
            'X-Content-Type-Options': 'nosniff'
        })
        .send(image);
}
