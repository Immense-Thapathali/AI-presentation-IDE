import {
  Braces,
  File,
  FileCode2,
  FileImage,
  FileText,
  FileType2,
  FileVideo,
  Sigma,
} from 'lucide-react'

export function fileKind(name: string) {
  const extension = name.split('.').at(-1)?.toLowerCase() ?? ''
  switch (extension) {
    case 'tex':
    case 'typ':
    case 'sty':
    case 'bib':
      return { Icon: Sigma, kind: 'tex' }
    case 'py':
      return { Icon: FileCode2, kind: 'python' }
    case 'json':
    case 'yaml':
    case 'yml':
      return { Icon: Braces, kind: 'data' }
    case 'md':
    case 'txt':
      return { Icon: FileText, kind: 'text' }
    case 'pdf':
      return { Icon: FileType2, kind: 'pdf' }
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'svg':
      return { Icon: FileImage, kind: 'image' }
    case 'mp4':
    case 'webm':
      return { Icon: FileVideo, kind: 'video' }
    default:
      return { Icon: File, kind: 'other' }
  }
}
