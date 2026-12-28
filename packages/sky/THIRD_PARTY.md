# Third-party material

| What | Licence | How it is used |
|---|---|---|
| Star list of [d3-celestial](https://github.com/ofrohn/d3-celestial) (`data/stars.6.json`), Copyright (c) 2015 Olaf Frohn | BSD 3-Clause, below | Position, magnitude and colour of 5,044 stars, packed into `src/star-data.js` |

d3-celestial took these from XHIP, an Extended Hipparcos Compilation (Anderson and Francis 2012, VizieR V/137D), which builds on ESA's Hipparcos catalogue. The BSD licence allows a paid product. XHIP and Hipparcos ask to be cited, which this file and the design note do. Their own pages could not be read from the build computer on 25 Dec 2026, so have them read once before the first sale.

The formulas follow published papers, named beside each one in `src/`. No map of night brightness is included: the World Atlas of Artificial Night Sky Brightness (Falchi and others 2016) is not used.

```
Copyright (c) 2015, Olaf Frohn
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
