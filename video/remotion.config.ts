import { Config } from "@remotion/cli/config";

Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);

/*
 * This film makes heavy use of large-scale transforms (camera) over
 * high-resolution images. Chrome's default sometimes re-rasterizes every
 * frame and makes rendering slow; scale 1 + jpeg is already enough for
 * 1080p output.
 */
Config.setScale(1);
Config.setCodec("h264");
/*
 * CRF 20, not 18. This film's content is flat graphics and crisp text, not
 * camera footage: at 18 the file becomes ~85 MB with not a single visible
 * difference. That size makes the video hard to send to people, and a pitch
 * video that can't be sent is useless.
 */
Config.setCrf(20);
