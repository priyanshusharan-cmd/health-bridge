"""Operator commands, for whoever runs the server.

    python -m app.manage reset-two-step someone@clinic.example

Use it when a clinic's only administrator has lost both the phone and the recovery codes. Confirm who is
asking first: this removes the second step from their account until they set it up again.
"""

from __future__ import annotations

import sys

from .core import db


def main(args: list[str]) -> int:
    if len(args) != 2 or args[0] != 'reset-two-step':
        print(__doc__)
        return 2
    from .api.deps import end_all_sessions, forget_user
    from .services import two_step

    user = db.db().users.find_one({'email': args[1].strip().lower()}, {'_id': 1, 'two_step': 1})
    if not user:
        print('No account uses that email.')
        return 1
    two_step.turn_off(user['_id'])
    end_all_sessions(user['_id'])
    forget_user(user['_id'])
    print('Two-step sign-in was removed and every device was signed out.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
