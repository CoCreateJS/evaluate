// Pure numerical helpers; no evaluator or database dependencies.
function number(x) {
    if (!Number.isFinite(x)) throw new TypeError('Expected a finite number');
    return x;
}
function vector(a) {
    if (!Array.isArray(a) && !(ArrayBuffer.isView(a) && typeof a.length === 'number')) throw new TypeError('Expected numeric array');
    return a;
}
function pair(a,b) {
    vector(a); vector(b);
    if (a.length !== b.length) throw new RangeError('Dimension mismatch');
}
function finite(x) { if (!Number.isFinite(x)) throw new RangeError('Numerical overflow'); return x; }
export function statistics(a, sample = false) {
    vector(a); let sum=0, mean=0, m2=0, min=Infinity, max=-Infinity;
    for(let i=0;i<a.length;i++) {
        const x=number(a[i]); sum+=x; const delta=x-mean; mean+=delta/(i+1); m2+=delta*(x-mean); min=Math.min(min,x); max=Math.max(max,x);
    }
    const count=a.length, divisor=count-(sample?1:0);
    const variance=divisor>0?finite(Math.max(0,m2/divisor)):null;
    return {count,sum:finite(sum),mean:count?finite(mean):null,min:count?min:null,max:count?max:null,variance,standardDeviation:variance===null?null:Math.sqrt(variance)};
}
function weighted(a,w) {
    pair(a,w); let sum=0,total=0;
    for(let i=0;i<a.length;i++){const x=number(a[i]), k=number(w[i]); if(k<0)throw new RangeError('Negative weight');sum+=x*k;total+=k;}
    return [finite(sum),finite(total)];
}
export const Statistics=Object.freeze({statistics,mean:a=>statistics(a).mean,variance:(a,s)=>statistics(a,s).variance,standardDeviation:(a,s)=>statistics(a,s).standardDeviation,weightedSum:(a,w)=>weighted(a,w)[0],weightedMean:(a,w)=>{const [s,t]=weighted(a,w);return t?finite(s/t):null;}});
function combine(a,b,sign){pair(a,b);const out=new Array(a.length);for(let i=0;i<a.length;i++)out[i]=finite(number(a[i])+sign*number(b[i]));return out;}
function scale(a,k){vector(a);number(k);const out=new Array(a.length);for(let i=0;i<a.length;i++)out[i]=finite(number(a[i])*k);return out;}
function magnitude(a){vector(a);let max=0,s=0;for(let i=0;i<a.length;i++){const x=Math.abs(number(a[i]));if(x>max){s=1+s*(max/x)**2;max=x;}else if(x)s+=(x/max)**2;}return finite(max*Math.sqrt(s));}
function dot(a,b){pair(a,b);let s=0;for(let i=0;i<a.length;i++)s+=number(a[i])*number(b[i]);return finite(s);}
function euclidean(a,b){pair(a,b);let max=0,s=0;for(let i=0;i<a.length;i++){const x=Math.abs(finite(number(a[i])-number(b[i])));if(x>max){s=1+s*(max/x)**2;max=x;}else if(x)s+=(x/max)**2;}return finite(max*Math.sqrt(s));}
function manhattan(a,b){pair(a,b);let s=0;for(let i=0;i<a.length;i++)s+=Math.abs(number(a[i])-number(b[i]));return finite(s);}
function cosineSimilarity(a,b){pair(a,b);const x=magnitude(a),y=magnitude(b);if(!x||!y)return null;let s=0;for(let i=0;i<a.length;i++)s+=(a[i]/x)*(b[i]/y);return Math.max(-1,Math.min(1,s));}
function centroid(points,weights){vector(points);if(weights!==undefined)pair(points,weights);if(!points.length)return null;const out=new Array(vector(points[0]).length).fill(0);let total=0;for(let i=0;i<points.length;i++){const p=points[i];pair(out,p);const w=weights===undefined?1:number(weights[i]);if(w<0)throw new RangeError('Negative weight');total+=w;for(let j=0;j<out.length;j++)out[j]+=number(p[j])*w;}finite(total);return total?out.map(x=>finite(x/total)):null;}
export const Vector=Object.freeze({add:(a,b)=>combine(a,b,1),subtract:(a,b)=>combine(a,b,-1),scale,dot,magnitude,normalize:a=>{const m=magnitude(a);return m?Array.from(a,x=>x/m):null;},euclidean,manhattan,cosineSimilarity,cosineDistance:(a,b)=>{const s=cosineSimilarity(a,b);return s===null?null:1-s;},centroid});
const radians=x=>number(x)*Math.PI/180, degrees=x=>number(x)*180/Math.PI;
// Match Utils coordinate representations; retain Evaluate's strict error contract.
function coordinates(p){
    let lat,lon;
    if(Array.isArray(p)&&p.length>=2)[lon,lat]=p;
    else if(p&&typeof p==='object'){
        if(p.type==='Point')return coordinates(p.coordinates);
        lat=p.latitude??p.lat;lon=p.longitude??p.lng??p.lon;
    }
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)throw new RangeError('Invalid coordinates');
    return [radians(lat),radians(lon)];
}
// Same great-circle formula and mean Earth radius as Utils; meters remain public.
function distance(a,b,radius=6371008.8){const [p,l]=coordinates(a),[q,m]=coordinates(b);if(number(radius)<=0)throw new RangeError('Invalid radius');const h=Math.sin((q-p)/2)**2+Math.cos(p)*Math.cos(q)*Math.sin((m-l)/2)**2;return finite(2*radius*Math.atan2(Math.sqrt(Math.min(1,h)),Math.sqrt(Math.max(0,1-h))));}
function sphericalCentroid(points,weights){vector(points);if(weights!==undefined)pair(points,weights);let x=0,y=0,z=0,totalWeight=0;for(let i=0;i<points.length;i++){const [p,l]=coordinates(points[i]);const w=weights===undefined?1:number(weights[i]);if(w<0)throw new RangeError('Negative weight');x+=w*Math.cos(p)*Math.cos(l);y+=w*Math.cos(p)*Math.sin(l);z+=w*Math.sin(p);totalWeight+=w;}finite(totalWeight);if(!totalWeight||Math.hypot(x,y,z)<=totalWeight*1e-15)return null;return {latitude:degrees(Math.atan2(z,Math.hypot(x,y))),longitude:degrees(Math.atan2(y,x)),totalWeight};}
export const Spatial=Object.freeze({radians,degrees,distance,centroid:sphericalCentroid});

// Exact neighborhood analysis. No index, DB, or evaluator dependency.
const metrics = Object.freeze({euclidean, manhattan, cosine: Vector.cosineDistance, spherical: distance});
function neighborhood(points, options = {}) {
    if (!Array.isArray(points)) throw new TypeError('Expected points array');
    const {metric = 'euclidean', radius, weights, minPoints = 1} = options;
    if (!Object.hasOwn(metrics, metric)) throw new RangeError('Unknown metric');
    if (number(radius) < 0) throw new RangeError('Negative radius');
    if (!Number.isSafeInteger(minPoints) || minPoints < 1) throw new RangeError('Invalid minPoints');
    if (weights !== undefined) pair(points, weights);
    const measure = metrics[metric], n = points.length;
    const counts = new Array(n).fill(1), totals = new Array(n), w = new Array(n);
    for (let i=0;i<n;i++) {
        w[i] = weights === undefined ? 1 : number(weights[i]);
        if (w[i]<0) throw new RangeError('Negative weight');
        if (measure(points[i],points[i]) === null) throw new RangeError('Undefined distance');
        if (i && metric !== 'spherical') pair(points[0],points[i]);
        totals[i]=w[i];
    }
    for (let i=0;i<n;i++) for(let j=i+1;j<n;j++) {
        const d=measure(points[i],points[j]);
        if(d===null) throw new RangeError('Undefined distance');
        if(d<=radius){counts[i]++;counts[j]++;totals[i]+=w[j];totals[j]+=w[i];}
    }
    const result=new Array(n);
    for(let i=0;i<n;i++) result[i]={index:i,count:counts[i],weight:finite(totals[i]),core:counts[i]>=minPoints};
    return result;
}
function peak(points, options) {
    const rows=neighborhood(points,options); let best=null;
    for(const row of rows) if(row.core && (!best || row.weight>best.weight)) best=row;
    return best;
}
export const Density=Object.freeze({neighborhood,peak,cluster});

// Request-local streaming accumulation, with no retained input collection.
export function createCentroidAccumulator(metric='euclidean') {
    if(metric!=='euclidean' && metric!=='spherical') throw new RangeError('Unknown centroid geometry');
    let sums=null,scratch=null,totalWeight=0,count=0;
    return {
        add(point, weight=1) {
            number(weight); if(weight<0)throw new RangeError('Negative weight');
            let p=point;
            if(metric==='spherical'){const [lat,lon]=coordinates(point);p=[Math.cos(lat)*Math.cos(lon),Math.cos(lat)*Math.sin(lon),Math.sin(lat)];}
            vector(p); if(sums)pair(sums,p);
            const next=scratch || new Array(p.length);
            for(let i=0;i<p.length;i++)next[i]=finite((sums?.[i]??0)+number(p[i])*weight);
            const total=finite(totalWeight+weight);
            scratch=sums; sums=next;totalWeight=total;count++;
        },
        result() {
            let center=null;
            if(totalWeight && metric==='euclidean')center=sums.map(x=>finite(x/totalWeight));
            if(totalWeight && metric==='spherical' && Math.hypot(...sums)>totalWeight*1e-15)center={latitude:degrees(Math.atan2(sums[2],Math.hypot(sums[0],sums[1]))),longitude:degrees(Math.atan2(sums[1],sums[0]))};
            return {count,totalWeight,centroid:center};
        }
    };
}

// Exact DBSCAN with linear auxiliary storage; neighborhoods are scanned on demand.
function cluster(points, options = {}) {
    const rows = neighborhood(points, options);
    const measure = metrics[options.metric ?? 'euclidean'];
    const radius = options.radius;
    const labels = new Array(points.length).fill(-1);
    let count = 0;
    for (let i = 0; i < points.length; i++) {
        if (!rows[i].core || labels[i] !== -1) continue;
        const queue = [i];
        labels[i] = count;
        for (let k = 0; k < queue.length; k++) {
            const a = queue[k];
            for (let j = 0; j < points.length; j++) {
                if (labels[j] !== -1 || measure(points[a], points[j]) > radius) continue;
                labels[j] = count;
                if (rows[j].core) queue.push(j);
            }
        }
        count++;
    }
    return {labels, count};
}
