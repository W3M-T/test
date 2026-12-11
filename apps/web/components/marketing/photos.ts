/** Photos shared by the landing page and the marketing pages (public/pages, 4:5 portraits). */
import type { StaticImageData } from 'next/image';
import type { PhotoKey } from '@/lib/marketing';
import backyard from '@/public/pages/backyard.jpg';
import barbershop from '@/public/pages/barbershop.jpg';
import bench from '@/public/pages/bench.jpg';
import cookout from '@/public/pages/cookout.jpg';
import couch from '@/public/pages/couch.jpg';
import homework from '@/public/pages/homework.jpg';
import kitchen from '@/public/pages/kitchen.jpg';
import laundromat from '@/public/pages/laundromat.jpg';
import night from '@/public/pages/night.jpg';
import pickup from '@/public/pages/pickup.jpg';
import playground from '@/public/pages/playground.jpg';
import porch from '@/public/pages/porch.jpg';
import scrubs from '@/public/pages/scrubs.jpg';
import stairs from '@/public/pages/stairs.jpg';
import stove from '@/public/pages/stove.jpg';
import stroller from '@/public/pages/stroller.jpg';

export const PHOTOS: Record<PhotoKey, StaticImageData> = {
  backyard, barbershop, bench, cookout, couch, homework, kitchen, laundromat, night, pickup, playground, porch, scrubs, stairs, stove, stroller,
};
