Test fixtures. Frames are from OpenCV's `samples/data/vtest.avi` pedestrian clip.
`gt_counts.csv` / `gt_boxes.csv` are hand annotations made for pipeline testing (approximate).
`ext_counts_example.csv` is a format example for importing external model outputs (values are illustrative, used only by the automated test).
`fake-cam.y4m` (git-ignored) is generated with:
ffmpeg -ss 20 -t 8 -i vtest.avi -vf scale=640:480,fps=15 -pix_fmt yuv420p fake-cam.y4m
