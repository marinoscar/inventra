// Photos taken with the camera button on another screen, handed to /capture.
// Memory only: a reload starts over.
let waiting: File[] = [];

export const handOver = (files: File[]) => {
  waiting = files;
};

export const takeHandedOver = () => {
  const files = waiting;
  waiting = [];
  return files;
};
