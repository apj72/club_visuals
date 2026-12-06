"""Chunked SAM 2.1 MLX video-mask worker for Apple Silicon."""
import gc
import json
from pathlib import Path
import sys
import time
import cv2
import numpy as np
from PIL import Image
from mlx_sam import SAM2VideoPredictor

request_path=Path(sys.argv[1]);data=json.loads(request_path.read_text())
source=Path(data['source']);out=Path(data['output']);out.mkdir(parents=True,exist_ok=True)
outline_out=Path(data['outlineOutput']);outline_out.mkdir(parents=True,exist_ok=True)
status=Path(data['status']);prompts=data['prompts'];fps=float(data.get('fps',30));w=int(data['width']);h=int(data['height'])
count=int(data['frames']);chunk_frames=max(30,min(150,int(data.get('chunk_frames',90))))

def publish(**values):
    current={**data.get('state',{}),**values,'updated':time.time()};data['state']=current
    temp=status.with_suffix('.tmp');temp.write_text(json.dumps(current));temp.replace(status)

def save_mask(frame_idx,logits):
    # SAM returns full-resolution logits; sigmoid preserves a soft antialiased edge.
    matte=1.0/(1.0+np.exp(-np.clip(np.asarray(logits).squeeze().astype(np.float32),-20,20)))
    if matte.shape!=(h,w):matte=cv2.resize(matte,(w,h),interpolation=cv2.INTER_LINEAR)
    # Remove tiny islands and holes, then simplify the silhouette before using it
    # for either the transparent cutout or its review contour. This avoids the
    # frame-to-frame sparkle SAM can leave around clothing and hands.
    binary=(matte>=0.5).astype(np.uint8)
    binary=cv2.morphologyEx(binary,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(7,7)))
    binary=cv2.morphologyEx(binary,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(3,3)))
    count,labels,stats,_=cv2.connectedComponentsWithStats(binary,8)
    if count>1:
        largest_area=int(stats[1:,cv2.CC_STAT_AREA].max())
        # Keep meaningful detached limbs and hands. Only discard very small
        # islands; retaining the largest component alone can erase an arm when
        # SAM briefly separates it from the torso during motion.
        minimum_area=max(32,int(largest_area*0.001))
        keep=[index for index in range(1,count) if stats[index,cv2.CC_STAT_AREA]>=minimum_area]
        binary=np.isin(labels,keep).astype(np.uint8)
    smooth=cv2.GaussianBlur(binary.astype(np.float32),(5,5),0.8)
    pixels=np.clip(smooth*255,0,255).astype(np.uint8)
    rgba=np.empty((h,w,4),dtype=np.uint8)
    rgba[:,:,:3]=pixels[:,:,None]
    rgba[:,:,3]=pixels
    Image.fromarray(rgba,mode='RGBA').save(out/f'{frame_idx:06d}.png')
    contours,_=cv2.findContours((pixels>=128).astype(np.uint8),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    edge=np.zeros((h,w),dtype=np.uint8)
    for contour in contours:
        if cv2.contourArea(contour)<max(32,int(w*h*0.00001)):
            continue
        contour=cv2.approxPolyDP(contour,1.5,True)
        cv2.drawContours(edge,[contour],-1,255,2,lineType=cv2.LINE_AA)
    contour=np.zeros((h,w,4),dtype=np.uint8)
    contour[:,:,:3]=np.asarray([105,255,85],dtype=np.uint8)
    contour[:,:,3]=np.clip(edge.astype(np.uint16)*235//255,0,235).astype(np.uint8)
    Image.fromarray(contour,mode='RGBA').save(outline_out/f'{frame_idx:06d}.png')

if not prompts:raise ValueError('Add a positive click on the person first')
anchor=max(0,min(count-1,round(float(data.get('anchor',prompts[0]['time']))*fps)))
by_frame={}
for prompt in prompts:
    frame_idx=max(0,min(count-1,round(float(prompt['time'])*fps)))
    frame_prompt=by_frame.setdefault(frame_idx,{'points':[],'labels':[],'box':None})
    for point in prompt.get('points',[]):
        frame_prompt['points'].append([point['x']*w,point['y']*h]);frame_prompt['labels'].append(int(point['label']))
    if prompt.get('outline'):
        outline=np.asarray(prompt['outline'],dtype=np.float32)
        box=np.asarray([outline[:,0].min()*w,outline[:,1].min()*h,outline[:,0].max()*w,outline[:,1].max()*h],dtype=np.float32)
        frame_prompt['box']=box if frame_prompt['box'] is None else np.asarray([min(frame_prompt['box'][0],box[0]),min(frame_prompt['box'][1],box[1]),max(frame_prompt['box'][2],box[2]),max(frame_prompt['box'][3],box[3])],dtype=np.float32)
if not any(record['box'] is not None or 1 in record['labels'] for record in by_frame.values()):
    raise ValueError('Draw an outline around the person or add a positive Keep click')

chunks=[];start=0
while start<count:
    end=min(count,start+chunk_frames);chunks.append((start,end))
    if end==count:break
    start=end-1 # share one frame so adjacent chunks have a precise mask handoff
anchor_chunk=next(i for i,(start,end) in enumerate(chunks) if start<=anchor<end)
publish(status='loading',progress=0,message='Loading the local SAM 2.1 model…')
predictor=SAM2VideoPredictor.from_pretrained(data.get('model','avbiswas/sam2.1-hiera-small-mlx'),image_size=768)
capture=cv2.VideoCapture(str(source))
if not capture.isOpened():raise ValueError('The tracking worker could not open the trimmed source video')
done=set()

def run_chunk(index,seed_frame=None,reverse=False,seed_from_clicks=False):
    start,end=chunks[index];frame_dir=out.parent/f'chunk-{index:04d}';frame_dir.mkdir(parents=True,exist_ok=True)
    capture.set(cv2.CAP_PROP_POS_FRAMES,start)
    for local_idx in range(end-start):
        ok,frame=capture.read()
        if not ok:raise ValueError(f'Could not decode tracking frame {start+local_idx}')
        frame=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)
        Image.fromarray(frame).save(frame_dir/f'{local_idx:06d}.jpg',quality=96)
    state=predictor.init_state(str(frame_dir),precompute_image_features=True,feature_batch_size=2)
    local_seed=None
    if seed_frame is not None:
        local_seed=seed_frame-start
        with Image.open(out/f'{seed_frame:06d}.png') as saved:
            seed=np.asarray(saved.getchannel('A'),dtype=np.float32)/255.0
        predictor.add_new_mask(state,frame_idx=local_seed,obj_id=1,mask=seed)
    for frame_idx,frame_prompt in sorted(by_frame.items()):
        if start<=frame_idx<end:
            points=np.asarray(frame_prompt['points'],dtype=np.float32).reshape(-1,2)
            labels=np.asarray(frame_prompt['labels'],dtype=np.int32)
            # Prompt coordinates are in pixels of the extracted source frame.
            # The MLX predictor resizes that frame to its square model input;
            # normalize_coords=True performs the required source-to-model scaling.
            predictor.add_new_points_or_box(state,frame_idx=frame_idx-start,obj_id=1,points=points if len(points) else None,labels=labels if len(labels) else None,box=frame_prompt['box'],normalize_coords=True,clear_old_points=True)
    begin=(anchor-start) if seed_from_clicks else local_seed
    direction=reverse
    for frame_idx,obj_ids,masks in predictor.propagate_in_video(state,start_frame_idx=begin,reverse=direction):
        frame_idx=start+int(frame_idx)
        if frame_idx in done:continue
        position=next((i for i,value in enumerate(obj_ids) if int(value)==1),None)
        if position is None:continue
        save_mask(frame_idx,masks[position]);done.add(frame_idx)
        if len(done)%5==0 or len(done)==count:
            publish(status='tracking',progress=len(done)/count,message=f'Tracked {len(done)} of {count} frames across the selected range…')
    capture.set(cv2.CAP_PROP_POS_FRAMES,0)
    del state
    gc.collect()

try:
    # Start at the user's playhead, then carry the subject mask through adjacent
    # chunks in both directions. This keeps RAM bounded on long phone videos.
    publish(status='tracking',progress=0,message='Segmenting the selected subject and tracking through the clip…')
    run_chunk(anchor_chunk,seed_from_clicks=True,reverse=True)
    run_chunk(anchor_chunk,seed_from_clicks=True,reverse=False)
    for index in range(anchor_chunk-1,-1,-1):
        boundary=chunks[index][1]-1
        run_chunk(index,seed_frame=boundary,reverse=True)
    for index in range(anchor_chunk+1,len(chunks)):
        boundary=chunks[index][0]
        run_chunk(index,seed_frame=boundary,reverse=False)
    if len(done)<count:raise ValueError(f'Tracking returned {len(done)} of {count} frames')
    publish(status='complete',progress=1,message=f'Subject outline ready across {len(done)} frames.',frames=len(done),width=w,height=h)
finally:
    capture.release()
    gc.collect()
