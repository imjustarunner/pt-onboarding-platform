import { DIAGRAM_IMAGE_LIMIT } from './diagramModel.js';
// Decode and re-encode raster input; never embed arbitrary SVG, remote URLs,
// or the original file's metadata. Caller must use session-authorized materials.
export async function prepareDiagramImage(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024)throw new Error('Choose a JPEG, PNG or WebP image under 12 MB.');
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();img.src=url;await img.decode();
  if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>32e6)throw new Error('Use an image with at most 32 megapixels.');
  const ratio=img.naturalWidth/img.naturalHeight;if(ratio<.25||ratio>4)throw new Error('Crop the image to a ratio between 1:4 and 4:1.');
  let scale=Math.min(1,960/Math.max(img.naturalWidth,img.naturalHeight));
  const c=document.createElement('canvas');
  for(let i=0;i<6;i++){
   c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
   const image=c.toDataURL('image/jpeg',.84);if(image.length<=DIAGRAM_IMAGE_LIMIT)return {image,ratio:c.width/c.height};scale*=.75;
  }
  throw new Error('This image is too detailed for a shared board. Crop or use a smaller image.');
 }finally{URL.revokeObjectURL(url);}
}
