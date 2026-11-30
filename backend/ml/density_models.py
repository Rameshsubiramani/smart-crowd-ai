"""Density-map crowd counting models for very dense crowds: CSRNet and MCNN (PyTorch architectures).

These are faithful architecture definitions so they can be TRAINED or loaded with weights you obtain/train yourself
(e.g. on ShanghaiTech / UCF-QNRF). No pretrained weights are bundled and no accuracy is claimed.
 - MCNN: Zhang et al., "Single-Image Crowd Counting via Multi-Column Convolutional Neural Network", CVPR 2016.
 - CSRNet: Li, Zhang & Chen, "CSRNet: Dilated Convolutional Neural Networks for Understanding the Highly Congested Scenes", CVPR 2018.
Count = sum of the predicted density map.
"""
import torch
import torch.nn as nn


class MCNN(nn.Module):
    def __init__(self):
        super().__init__()
        def col(k, c):
            return nn.Sequential(
                nn.Conv2d(3, c[0], k[0], padding=k[0] // 2), nn.ReLU(True), nn.MaxPool2d(2),
                nn.Conv2d(c[0], c[1], k[1], padding=k[1] // 2), nn.ReLU(True), nn.MaxPool2d(2),
                nn.Conv2d(c[1], c[2], k[1], padding=k[1] // 2), nn.ReLU(True),
                nn.Conv2d(c[2], c[3], k[1], padding=k[1] // 2), nn.ReLU(True))
        self.b1 = col((9, 7), (16, 32, 16, 8)); self.b2 = col((7, 5), (20, 40, 20, 10)); self.b3 = col((5, 3), (24, 48, 24, 12))
        self.fuse = nn.Conv2d(30, 1, 1)

    def forward(self, x):
        return self.fuse(torch.cat([self.b1(x), self.b2(x), self.b3(x)], 1))


class CSRNet(nn.Module):
    def __init__(self, load_vgg_weights: bool = False):
        super().__init__()
        cfg_front = [64, 64, "M", 128, 128, "M", 256, 256, 256, "M", 512, 512, 512]
        cfg_back = [512, 512, 512, 256, 128, 64]
        self.frontend = self._make(cfg_front, 3, 1)
        self.backend = self._make(cfg_back, 512, 2)
        self.output = nn.Conv2d(64, 1, 1)
        if load_vgg_weights:  # initialise front-end from ImageNet VGG-16 (torchvision download)
            from torchvision.models import VGG16_Weights, vgg16
            vgg = vgg16(weights=VGG16_Weights.IMAGENET1K_V1)
            src = [m for m in vgg.features if isinstance(m, nn.Conv2d)][:10]
            dst = [m for m in self.frontend if isinstance(m, nn.Conv2d)]
            for s, d in zip(src, dst):
                d.weight.data.copy_(s.weight.data); d.bias.data.copy_(s.bias.data)

    @staticmethod
    def _make(cfg, in_ch, dilation):
        layers = []
        for v in cfg:
            if v == "M":
                layers.append(nn.MaxPool2d(2))
            else:
                layers += [nn.Conv2d(in_ch, v, 3, padding=dilation, dilation=dilation), nn.ReLU(True)]; in_ch = v
        return nn.Sequential(*layers)

    def forward(self, x):
        return self.output(self.backend(self.frontend(x)))


def load(kind: str, weights: str | None = None, device: str = "cpu"):
    net = MCNN() if kind.lower() == "mcnn" else CSRNet()
    if weights:
        sd = torch.load(weights, map_location=device)
        net.load_state_dict(sd.get("state_dict", sd))
    else:
        print(f"WARNING: {kind} has no trained weights loaded – outputs are meaningless until you train it.")
    return net.to(device).eval()


@torch.no_grad()
def count_image(net, bgr_image, device: str = "cpu") -> float:
    import numpy as np
    rgb = bgr_image[..., ::-1].astype(np.float32) / 255.0
    rgb = (rgb - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    x = torch.tensor(rgb.transpose(2, 0, 1)[None], dtype=torch.float32, device=device)
    return float(net(x).sum().item())
