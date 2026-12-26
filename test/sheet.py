import sys
from PIL import Image
out, w, cols, *fs = sys.argv[1:]; w=int(w); cols=int(cols); im=[Image.open(f) for f in fs]; im=[i.resize((w,int(i.height*w/i.width))) for i in im]; h=max(i.height for i in im)
s=Image.new('RGB',(w*cols+6*(cols-1),(h+6)*((len(im)+cols-1)//cols)),(120,40,40))
for k,i in enumerate(im): s.paste(i,((k%cols)*(w+6),(k//cols)*(h+6)))
s.save(out,quality=85)
