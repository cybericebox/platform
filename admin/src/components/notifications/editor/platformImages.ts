import { emailImageUrl, uploadEmailImage } from "@/api/notifications/emailTemplates"
import { mediaUrl } from "@/api/client"

/** Where the platform keeps the pictures of its letters. */
export const platformImages = {
  onUploadImage: async (file: File) => (await uploadEmailImage(file)).FileID,
  imageURL: (fileID: string) => mediaUrl(emailImageUrl(fileID)) ?? "",
}
