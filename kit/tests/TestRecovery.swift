@main struct TestRecovery {
  static func main() {
    var policy = Recovery()
    precondition(policy.shouldReload(at: 0))
    precondition(policy.shouldReload(at: 5))
    precondition(!policy.shouldReload(at: 59))
    policy.reset()
    precondition(policy.shouldReload(at: 61))
    precondition(policy.shouldReload(at: 91))
    precondition(policy.shouldReload(at: 121))
    precondition(!policy.shouldReload(at: 122))
  }
}
