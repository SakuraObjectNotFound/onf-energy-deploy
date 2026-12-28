# SPDX-FileCopyrightText: 2026 object not found
# SPDX-License-Identifier: MIT

import unittest
from unittest.mock import Mock, patch

from capacity import observe


class CapacityTest(unittest.TestCase):
    def test_concurrent_peak_includes_initial_reading_and_excludes_disjoint_peaks(self):
        psutil = Mock()
        psutil.cpu_count.return_value = 2
        java, mysql = Mock(), Mock()
        psutil.Process.side_effect = [java, mysql]
        for process, initial, final in ((java, 100, 50), (mysql, 30, 60)):
            process.memory_info.side_effect = [Mock(rss=initial), Mock(rss=final)]
            process.cpu_percent.return_value = 10
        with patch.dict("sys.modules", {"psutil": psutil}), \
                patch("capacity.time.monotonic", side_effect=[0, 0, 1, 1]), \
                patch("capacity.time.sleep"):
            result = observe({"java": 1, "mysql": 2}, seconds=1, interval=1)
        self.assertEqual(result["concurrentPeakRssBytes"], 130)
        self.assertEqual(result["processes"]["java"]["peakRssBytes"], 100)
        self.assertEqual(result["processes"]["mysql"]["peakRssBytes"], 60)
        self.assertEqual(result["observations"], 1)
        self.assertEqual(result["combinedHostCpuP95"], 10)
