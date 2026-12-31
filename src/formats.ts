interface Format {
  extensions: string[]
  /** The first type is the standard one; the rest are other names that devices use for it. */
  types: string[]
}

const FORMATS: Format[] = [
  { extensions: ['mp3'], types: ['audio/mpeg'] },
  { extensions: ['flac'], types: ['audio/flac', 'audio/x-flac'] },
  { extensions: ['m4a', 'm4b', 'mp4'], types: ['audio/mp4', 'audio/x-m4a'] },
  { extensions: ['aac'], types: ['audio/aac'] },
  { extensions: ['wav'], types: ['audio/wav', 'audio/x-wav'] },
  { extensions: ['ogg', 'oga', 'opus'], types: ['audio/ogg'] },
  { extensions: ['weba', 'webm'], types: ['audio/webm'] },
  { extensions: ['aif', 'aiff'], types: ['audio/aiff', 'audio/x-aiff'] },
  { extensions: ['caf'], types: ['audio/x-caf'] },
]

const EXTENSION = new RegExp(`\\.(${FORMATS.flatMap((f) => f.extensions).join('|')})$`, 'i')

export const stripExtension = (filename: string): string => filename.replace(EXTENSION, '')

/** File picker filter covering every format that this browser says it can play. */
export function acceptedFormats(canPlay: (type: string) => boolean): string {
  return FORMATS.filter((f) => f.types.some(canPlay))
    .flatMap((f) => [...f.extensions.map((e) => `.${e}`), ...f.types])
    .join(',')
}
