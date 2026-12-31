// Plan coordinates are the Blender X / Y of the project, so they can be read straight off the .blend file.
export const FLOOR = 2.15, EYE = 2.62, SCALE = 1.68; // the model is built about 1.68x life size
export const PLAN = { cx: 2.2, cy: .7, unit: 25.5 / 1600, w: 1600, h: 1280 };
// box: x0,y0,x1,y1  spot: where the hotspot sits  look: what you face on arrival
export const ROOMS = [
  { id: 'entry', name: 'Entrance', note: 'Console table and open shelving', box: [8.0, -4.8, 14.3, -1.0], spot: [11.875, -3.525], look: [6.2, -2.4, 3.9] },
  { id: 'living', name: 'Living room', note: 'Sectional sofa, picture wall and fireplace', box: [3.1, -.9, 10.6, 6.7], spot: [7.975, 0.125], look: [5.0, 7.2, 3.9] },
  { id: 'kitchen', name: 'Kitchen', note: 'Marble counters and a breakfast bar', box: [3.1, -8.8, 10.6, -4.5], spot: [7.275, -4.825], look: [6.3, -8.6, 4.15] },
  { id: 'lounge', name: 'Reading corner', note: 'Daybed under the tree painting', box: [3.1, -4.5, 8.0, -.9], spot: [7.575, -2.625], look: [3.2, -2.5, 4.0] },
  { id: 'sun', name: 'Sunroom', note: 'City view and the last of the sun', box: [3.1, 6.7, 10.6, 10.2], spot: [7.225, 7.875], look: [5.6, 11, 4.4] },
  { id: 'hall', name: 'Hallway', note: 'Leads to the bedrooms and bathroom', box: [-5.1, -1.1, 3.1, 1.0], spot: [0.975, -0.025], look: [9.5, .3, 4.3] },
  { id: 'master', name: 'Main bedroom', note: 'Backlit oak panel and gallery wall', box: [-9.8, -8.8, -2.9, -1.0], spot: [-4.275, -2.225], look: [-8.6, -6.4, 3.8] },
  { id: 'red', name: 'Second bedroom', note: 'Slatted wood wall and glass wardrobe', box: [-9.8, 1.0, -2.9, 6.7], spot: [-4.225, 2.175], look: [-9.4, 3.9, 3.9] },
  { id: 'study', name: 'Study', note: 'Desk by the window, off the second bedroom', box: [-9.8, 6.7, -2.9, 10.2], spot: [-5.725, 7.975], look: [-9.5, 8.6, 3.8] },
  { id: 'guest', name: 'Guest bedroom', note: 'Soft light through sheer curtains', box: [-2.7, 1.0, 3.1, 9.0], spot: [1.975, 2.275], look: [-1.4, 7.6, 3.7] },
  { id: 'bath', name: 'Bathroom', note: 'Stone vanity and a dark tiled shower', box: [-2.7, -4.6, 3.1, -1.1], spot: [-0.625, -1.775], look: [-2.2, -3.4, 4.1] }
];
export const TOUR = ['entry', 'lounge', 'kitchen', 'living', 'sun', 'hall', 'guest', 'red', 'study', 'master', 'bath'];
